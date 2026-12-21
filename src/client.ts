import type { HttpClient } from "@lyeve-labs/client";

// Types

export interface GraphQLResponse<T = unknown> {
  data: T | null;
  errors?: {
    message: string;
    locations?: { line: number; column: number }[];
    path?: string[];
  }[];
}

export interface GraphQLClientConfig {
  httpClient: HttpClient;
  /** Base URL for the GraphQL endpoint. Default: '' (relative path /api/v1/graphql). */
  baseUrl?: string;
  /** Auth token for WebSocket subscriptions. */
  token?: string;
}

export interface SubscriptionHandlers<T = unknown> {
  onData: (data: T) => void;
  onError?: (err: Error) => void;
  onComplete?: () => void;
}

export interface SubscriptionHandle {
  unsubscribe: () => void;
}

// Client

const IDLE_BEFORE_PING_MS = 45_000;
const PONG_TIMEOUT_MS = 15_000;

export class GraphQLClient {
  #config: GraphQLClientConfig;
  #httpClient: HttpClient;
  #baseUrl: string;
  #conn: Connection | null = null;

  constructor(config: GraphQLClientConfig) {
    this.#config = config;
    this.#httpClient = config.httpClient;
    this.#baseUrl = config.baseUrl ?? "";
  }

  /** Execute a GraphQL query via POST /api/v1/graphql. */
  async query<T = unknown>(
    query: string,
    variables?: Record<string, unknown>,
  ): Promise<GraphQLResponse<T>> {
    return this.#httpClient.post<GraphQLResponse<T>>(
      `${this.#baseUrl}/api/v1/graphql`,
      { query, variables },
    );
  }

  /** Execute a GraphQL mutation via POST /api/v1/graphql. */
  async mutate<T = unknown>(
    mutation: string,
    variables?: Record<string, unknown>,
  ): Promise<GraphQLResponse<T>> {
    return this.#httpClient.post<GraphQLResponse<T>>(
      `${this.#baseUrl}/api/v1/graphql`,
      { query: mutation, variables },
    );
  }

  /**
   * Subscribe to a GraphQL subscription over WebSocket (graphql-ws protocol).
   * Connects to ws://host/api/v1/graphql/ws.
   *
   * The ws URL is derived from the baseUrl. For http://localhost:3001,
   * the WebSocket connects to ws://localhost:3001/api/v1/graphql/ws.
   *
   * Every subscription of one client shares one socket. The first opens it
   * and the last to end closes it. A subscription made after the token
   * changed opens a new socket under the new token, and the subscriptions
   * already running stay on the old one until they end.
   */
  subscribe<T = unknown>(
    subscription: string,
    variables: Record<string, unknown> | undefined,
    handlers: SubscriptionHandlers<T>,
  ): SubscriptionHandle {
    const token = this.#config.token;
    if (!this.#conn || this.#conn.token !== token)
      this.#conn = this.#connect(token);
    const conn = this.#conn;
    const sub: Subscription = {
      id:
        (typeof crypto !== "undefined" && crypto.randomUUID?.()) ||
        `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      payload: { query: subscription, variables: variables ?? {} },
      handlers: handlers as SubscriptionHandlers,
    };
    conn.subs.set(sub.id, sub);
    if (conn.acked) conn.start(sub);

    return {
      unsubscribe: () => {
        if (!conn.subs.delete(sub.id)) return;
        // Before the ack the socket may still be connecting, where a send
        // throws, and the server holds no operation to complete.
        if (conn.acked)
          conn.ws.send(JSON.stringify({ id: sub.id, type: "complete" }));
        conn.releaseIfIdle();
      },
    };
  }

  #connect(token: string | undefined): Connection {
    const wsUrl = this.#baseUrl.replace(/^http/, "ws") + "/api/v1/graphql/ws";
    const ws = new WebSocket(wsUrl, "graphql-transport-ws");
    let keepAlive: ReturnType<typeof setTimeout> | undefined;

    const conn: Connection = {
      ws,
      token,
      acked: false,
      closed: false,
      subs: new Map(),
      start: (sub) =>
        ws.send(
          JSON.stringify({
            id: sub.id,
            type: "subscribe",
            payload: sub.payload,
          }),
        ),
      releaseIfIdle: () => {
        if (conn.subs.size > 0) return;
        detach();
        ws.close(1000);
      },
    };

    // The socket stops serving this client once, whichever way it ends, so
    // nothing reaches a handler afterward and the next subscription opens a
    // new socket.
    const detach = () => {
      clearTimeout(keepAlive);
      conn.closed = true;
      if (this.#conn === conn) this.#conn = null;
    };

    // A socket that ends under live subscriptions ends each of them once,
    // with the same error.
    const fail = (err: Error) => {
      detach();
      const live = [...conn.subs.values()];
      conn.subs.clear();
      for (const sub of live) sub.handlers.onError?.(err);
    };

    // Any message proves the connection alive. After a silence the client
    // pings, and a further silence means the connection is gone. A pong is
    // not required: earlier servers do not answer pings, but they ping
    // every 30 seconds while a subscription runs.
    const awaitTraffic = (pinged = false) => {
      clearTimeout(keepAlive);
      keepAlive = setTimeout(
        () => {
          if (!pinged) {
            ws.send(JSON.stringify({ type: "ping" }));
            awaitTraffic(true);
            return;
          }
          fail(
            new Error(
              "WebSocket connection lost: the server did not answer a ping",
            ),
          );
          ws.close();
        },
        pinged ? PONG_TIMEOUT_MS : IDLE_BEFORE_PING_MS,
      );
    };

    ws.onopen = () => {
      if (conn.closed) return;
      const payload = token ? { authorization: `Bearer ${token}` } : {};
      ws.send(JSON.stringify({ type: "connection_init", payload }));
      awaitTraffic();

      ws.onmessage = (e: MessageEvent) => {
        if (conn.closed) return;
        awaitTraffic();
        const msg = JSON.parse(e.data);
        if (msg.type === "ping") {
          ws.send(
            JSON.stringify(
              msg.payload === undefined
                ? { type: "pong" }
                : { type: "pong", payload: msg.payload },
            ),
          );
          return;
        }
        if (msg.type === "connection_ack") {
          conn.acked = true;
          for (const sub of conn.subs.values()) conn.start(sub);
          return;
        }
        const sub = conn.subs.get(msg.id);
        if (!sub) return;
        if (msg.type === "next") {
          sub.handlers.onData(msg.payload.data);
          return;
        }
        // An error ends the operation on the server just as a complete does.
        if (msg.type !== "error" && msg.type !== "complete") return;
        conn.subs.delete(sub.id);
        if (msg.type === "error")
          sub.handlers.onError?.(new Error(JSON.stringify(msg.payload)));
        else sub.handlers.onComplete?.();
        conn.releaseIfIdle();
      };
    };

    // An error event is always followed by a close event, which then has
    // nothing to add.
    ws.onerror = () => fail(new Error("WebSocket error"));

    ws.onclose = (e: CloseEvent) =>
      fail(
        new Error(
          `WebSocket closed with code ${e.code}` +
            (e.reason ? `: ${e.reason}` : ""),
        ),
      );

    return conn;
  }
}

interface Subscription {
  id: string;
  payload: { query: string; variables: Record<string, unknown> };
  handlers: SubscriptionHandlers;
}

interface Connection {
  ws: WebSocket;
  token: string | undefined;
  acked: boolean;
  closed: boolean;
  subs: Map<string, Subscription>;
  start: (sub: Subscription) => void;
  releaseIfIdle: () => void;
}

/** Create a GraphQL client backed by an existing HttpClient. */
export function createGraphQLClient(
  config: GraphQLClientConfig,
): GraphQLClient {
  return new GraphQLClient(config);
}
