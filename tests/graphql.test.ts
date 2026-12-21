import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createClient, ApiError } from "@lyeve-labs/client";
import { createGraphQLClient, GraphQLClient } from "../src/client.js";
import type { GraphQLResponse } from "../src/client.js";

// helpers

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function stubFetch(make: () => Response) {
  return vi.fn(async (_url: string, _init: RequestInit): Promise<Response> =>
    make(),
  );
}

// GraphQLClient

describe("GraphQLClient", () => {
  describe("constructor", () => {
    it("creates a GraphQLClient instance via factory", () => {
      const fetchFn = stubFetch(() => jsonResponse({}));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      expect(client).toBeInstanceOf(GraphQLClient);
    });

    it("defaults baseUrl to empty string", async () => {
      const fetchFn = stubFetch(() => jsonResponse({ data: { ok: true } }));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      await client.query("{ ok }");

      const [url] = fetchFn.mock.calls[0];
      expect(url).toBe("/api/v1/graphql");
    });
  });

  // query()

  describe("query()", () => {
    it("sends POST to /api/v1/graphql with query and variables", async () => {
      const fetchFn = stubFetch(() => jsonResponse({ data: null }));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      const q = "{ viewer { id } }";
      const vars = { id: "1" };
      await client.query(q, vars);

      const [url, init] = fetchFn.mock.calls[0];
      expect(url).toBe("/api/v1/graphql");
      expect(init.method).toBe("POST");
      expect(init.body).toBe(JSON.stringify({ query: q, variables: vars }));
    });

    it("returns the parsed GraphQLResponse", async () => {
      const response: GraphQLResponse<{ viewer: { id: string } }> = {
        data: { viewer: { id: "abc" } },
      };
      const fetchFn = stubFetch(() => jsonResponse(response));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      const result = await client.query<{ viewer: { id: string } }>(
        "{ viewer { id } }",
      );

      expect(result).toEqual(response);
      expect(result.data?.viewer.id).toBe("abc");
    });

    it("works without variables (undefined)", async () => {
      const fetchFn = stubFetch(() => jsonResponse({ data: { ping: true } }));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      const result = await client.query("{ ping }");

      expect(result.data).toEqual({ ping: true });

      // variables: undefined is passed through, and JSON.stringify strips it
      const [_, init] = fetchFn.mock.calls[0];
      const body = JSON.parse(init.body as string);
      expect(body.query).toBe("{ ping }");
      expect(body).not.toHaveProperty("variables");
    });

    it("propagates HTTP errors as ApiError", async () => {
      const fetchFn = stubFetch(() =>
        jsonResponse({ error: "rate limited" }, 429),
      );
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      const err = await client.query("{ fail }").catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ApiError);
      if (err instanceof ApiError) {
        expect(err.status).toBe(429);
        expect(err.message).toBe("rate limited");
        expect(err.name).toBe("ApiError");
      }
    });

    it("propagates 5xx errors as ApiError", async () => {
      const fetchFn = stubFetch(() =>
        jsonResponse("Internal Server Error", 502),
      );
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      const err = await client.query("{ fail }").catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ApiError);
      if (err instanceof ApiError) {
        expect(err.status).toBe(502);
      }
    });

    it("works with custom baseUrl", async () => {
      const fetchFn = stubFetch(() => jsonResponse({ data: { ok: true } }));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({
        httpClient,
        baseUrl: "http://localhost:3004",
      });

      await client.query("{ ok }");

      const [url] = fetchFn.mock.calls[0];
      expect(url).toBe("http://localhost:3004/api/v1/graphql");
    });
  });

  // mutate()

  describe("mutate()", () => {
    it("sends POST to /api/v1/graphql with query: mutation and variables", async () => {
      const fetchFn = stubFetch(() =>
        jsonResponse({ data: { createItem: { id: "1" } } }),
      );
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      const mutation =
        "mutation CreateItem($input: ItemInput!) { createItem(input: $input) { id } }";
      const vars = { input: { name: "test" } };
      await client.mutate(mutation, vars);

      const [url, init] = fetchFn.mock.calls[0];
      expect(url).toBe("/api/v1/graphql");
      expect(init.method).toBe("POST");
      const body = JSON.parse(init.body as string);
      // mutate sends { query: mutation, variables } - not { mutation, variables }
      expect(body.query).toBe(mutation);
      expect(body.variables).toEqual(vars);
    });

    it("returns the parsed GraphQLResponse", async () => {
      const response: GraphQLResponse<{ createItem: { id: string } }> = {
        data: { createItem: { id: "new-1" } },
      };
      const fetchFn = stubFetch(() => jsonResponse(response));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      const result = await client.mutate<{ createItem: { id: string } }>(
        "mutation { createItem { id } }",
      );

      expect(result).toEqual(response);
      expect(result.data?.createItem.id).toBe("new-1");
    });

    it("works without variables (undefined)", async () => {
      const fetchFn = stubFetch(() => jsonResponse({ data: { ok: true } }));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      const result = await client.mutate("mutation { ok }");

      expect(result.data).toEqual({ ok: true });

      const [_, init] = fetchFn.mock.calls[0];
      const body = JSON.parse(init.body as string);
      expect(body.query).toBe("mutation { ok }");
      expect(body).not.toHaveProperty("variables");
    });

    it("propagates HTTP errors as ApiError", async () => {
      const fetchFn = stubFetch(() =>
        jsonResponse({ error: "bad request" }, 400),
      );
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({ httpClient });

      const err = await client
        .mutate("mutation { fail }")
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ApiError);
      if (err instanceof ApiError) {
        expect(err.status).toBe(400);
        expect(err.message).toBe("bad request");
      }
    });

    it("works with custom baseUrl", async () => {
      const fetchFn = stubFetch(() => jsonResponse({ data: { ok: true } }));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({
        httpClient,
        baseUrl: "http://localhost:3004",
      });

      await client.mutate("mutation { ok }");

      const [url] = fetchFn.mock.calls[0];
      expect(url).toBe("http://localhost:3004/api/v1/graphql");
    });
  });

  // subscribe(): WebSocket graphql-ws protocol

  describe("subscribe()", () => {
    let originalWS: typeof WebSocket;
    let wsInstances: Array<{
      send: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
      url: string;
      protocol: string;
      triggerOpen: () => void;
      triggerMessage: (data: unknown) => void;
      triggerError: () => void;
      triggerClose: (code: number, reason?: string) => void;
    }> = [];

    beforeEach(() => {
      originalWS = globalThis.WebSocket;
      wsInstances = [];

      // Mock WebSocket with synchronous control
      globalThis.WebSocket = vi.fn(function (
        this: Record<string, unknown>,
        url: string,
        protocol?: string,
      ) {
        const send = vi.fn();
        const close = vi.fn();
        let onopen: (() => void) | null = null;
        let onmessage: ((e: MessageEvent) => void) | null = null;
        let onerror: ((e: Event) => void) | null = null;
        let onclose: ((e: CloseEvent) => void) | null = null;

        // Use getters/setters so the client can assign callbacks
        Object.defineProperties(this, {
          url: { value: url, enumerable: true },
          protocol: { value: protocol ?? "", enumerable: true },
          send: { value: send, enumerable: true },
          close: { value: close, enumerable: true },
          onopen: {
            get: () => onopen,
            set: (v: typeof onopen) => {
              onopen = v;
            },
            enumerable: true,
          },
          onmessage: {
            get: () => onmessage,
            set: (v: typeof onmessage) => {
              onmessage = v;
            },
            enumerable: true,
          },
          onerror: {
            get: () => onerror,
            set: (v: typeof onerror) => {
              onerror = v;
            },
            enumerable: true,
          },
          onclose: {
            get: () => onclose,
            set: (v: typeof onclose) => {
              onclose = v;
            },
            enumerable: true,
          },
        });

        wsInstances.push({
          send,
          close,
          url,
          protocol: protocol ?? "",
          triggerOpen: () => onopen?.(),
          triggerMessage: (data: unknown) =>
            onmessage?.(
              new MessageEvent("message", { data: JSON.stringify(data) }),
            ),
          triggerError: () => onerror?.(new Event("error")),
          triggerClose: (code: number, reason = "") =>
            onclose?.(new CloseEvent("close", { code, reason })),
        });

        return this;
      } as unknown as typeof WebSocket);
    });

    afterEach(() => {
      globalThis.WebSocket = originalWS;
      vi.useRealTimers();
    });

    function makeClient() {
      const fetchFn = stubFetch(() => jsonResponse({}));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      return createGraphQLClient({ httpClient });
    }

    function sent(ws: (typeof wsInstances)[number]) {
      return ws.send.mock.calls.map((c) => JSON.parse(c[0] as string));
    }

    it("connects with correct URL and graphql-transport-ws protocol", () => {
      const client = makeClient();
      client.subscribe("subscription { x }", undefined, { onData: () => {} });
      expect(globalThis.WebSocket).toHaveBeenCalledWith(
        "/api/v1/graphql/ws",
        "graphql-transport-ws",
      );
    });

    it("derives ws:// URL from http:// baseUrl", () => {
      const fetchFn = stubFetch(() => jsonResponse({}));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const client = createGraphQLClient({
        httpClient,
        baseUrl: "http://localhost:3001",
      });
      client.subscribe("subscription { x }", undefined, { onData: () => {} });
      expect(globalThis.WebSocket).toHaveBeenCalledWith(
        "ws://localhost:3001/api/v1/graphql/ws",
        "graphql-transport-ws",
      );
    });

    it("sends connection_init on open, then subscribe after connection_ack", () => {
      const client = makeClient();
      client.subscribe(
        "subscription { posts { id } }",
        { filter: "x" },
        { onData: () => {} },
      );

      const ws = wsInstances[0];
      // Trigger open
      ws.triggerOpen();

      // Should have sent connection_init
      expect(ws.send).toHaveBeenNthCalledWith(
        1,
        JSON.stringify({ type: "connection_init", payload: {} }),
      );

      // Simulate server sending connection_ack
      ws.triggerMessage({ type: "connection_ack" });

      // Should have sent subscribe with correct payload
      expect(ws.send.mock.calls.length).toBe(2);
      const subMsg = JSON.parse(ws.send.mock.calls[1][0]);
      expect(subMsg.type).toBe("subscribe");
      expect(subMsg.id).toBeTruthy();
      expect(subMsg.payload.query).toBe("subscription { posts { id } }");
      expect(subMsg.payload.variables).toEqual({ filter: "x" });
    });

    it("sends empty variables object when variables is undefined", () => {
      const client = makeClient();
      client.subscribe("subscription { x }", undefined, { onData: () => {} });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });

      const subMsg = JSON.parse(ws.send.mock.calls[1][0]);
      expect(subMsg.payload.variables).toEqual({});
    });

    it('calls onData when receiving "next" messages', () => {
      const client = makeClient();
      const onData = vi.fn();
      client.subscribe("subscription { x }", undefined, { onData });

      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const subId = JSON.parse(ws.send.mock.calls[1][0]).id;

      ws.triggerMessage({
        id: subId,
        type: "next",
        payload: { data: { posts: [{ id: "1", title: "Hello" }] } },
      });

      expect(onData).toHaveBeenCalledWith({
        posts: [{ id: "1", title: "Hello" }],
      });
    });

    it('calls onError when receiving "error" messages', () => {
      const client = makeClient();
      const onError = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });

      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const subId = JSON.parse(ws.send.mock.calls[1][0]).id;

      ws.triggerMessage({
        id: subId,
        type: "error",
        payload: [{ message: "unauthorized" }],
      });

      expect(onError).toHaveBeenCalledWith(expect.any(Error));
      expect(onError.mock.calls[0][0].message).toContain("unauthorized");
    });

    it('calls onComplete and closes WS on "complete"', () => {
      const client = makeClient();
      const onComplete = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onComplete,
      });

      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const subId = JSON.parse(ws.send.mock.calls[1][0]).id;

      ws.triggerMessage({ id: subId, type: "complete" });

      expect(onComplete).toHaveBeenCalled();
      expect(ws.close).toHaveBeenCalled();
    });

    it("stops calling handlers after unsubscribe", () => {
      const client = makeClient();
      const onData = vi.fn();
      const sub = client.subscribe("subscription { x }", undefined, { onData });

      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const subId = JSON.parse(ws.send.mock.calls[1][0]).id;

      sub.unsubscribe();
      expect(ws.close).toHaveBeenCalled();

      // Messages after unsubscribe are ignored
      ws.triggerMessage({
        id: subId,
        type: "next",
        payload: { data: "stale" },
      });
      expect(onData).not.toHaveBeenCalled();
    });

    it("calls onError on WebSocket transport error", () => {
      const client = makeClient();
      const onError = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });

      const ws = wsInstances[0];
      ws.triggerError();

      expect(onError).toHaveBeenCalledWith(expect.any(Error));
      expect(onError.mock.calls[0][0].message).toBe("WebSocket error");
    });

    it("ignores messages for other subscription IDs", () => {
      const client = makeClient();
      const onData = vi.fn();
      client.subscribe("subscription { x }", undefined, { onData });

      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });

      // Message with wrong id: should be ignored
      ws.triggerMessage({
        id: "wrong-id",
        type: "next",
        payload: { data: "nope" },
      });
      expect(onData).not.toHaveBeenCalled();
    });

    it("answers a server ping with a pong carrying its payload", () => {
      const client = makeClient();
      client.subscribe("subscription { x }", undefined, { onData: () => {} });
      const ws = wsInstances[0];
      ws.triggerOpen();

      ws.triggerMessage({ type: "ping" });
      ws.triggerMessage({ type: "connection_ack" });
      ws.triggerMessage({ type: "ping", payload: { at: 1 } });

      const pongs = sent(ws).filter((m) => m.type === "pong");
      expect(pongs).toEqual([
        { type: "pong" },
        { type: "pong", payload: { at: 1 } },
      ]);
    });

    it("reports a close the server makes before the ack, with its code and reason", () => {
      const client = makeClient();
      const onError = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();

      ws.triggerClose(4403, "Forbidden");

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0].message).toContain("4403");
      expect(onError.mock.calls[0][0].message).toContain("Forbidden");
    });

    it("reports a normal closure the client did not ask for", () => {
      const client = makeClient();
      const onError = vi.fn();
      const onComplete = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
        onComplete,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });

      ws.triggerClose(1000);

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0].message).toContain("1000");
      expect(onComplete).not.toHaveBeenCalled();
    });

    it("reports a dropped connection once, not again at the close that follows", () => {
      const client = makeClient();
      const onError = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });

      ws.triggerError();
      ws.triggerClose(1006);

      expect(onError).toHaveBeenCalledTimes(1);
    });

    it("does not report the close that a completed subscription asks for", () => {
      const client = makeClient();
      const onError = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const subId = sent(ws)[1].id;

      ws.triggerMessage({ id: subId, type: "complete" });
      ws.triggerClose(1005);

      expect(onError).not.toHaveBeenCalled();
    });

    it("unsubscribe completes the operation and closes normally, unreported", () => {
      const client = makeClient();
      const onError = vi.fn();
      const sub = client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const subId = sent(ws)[1].id;

      sub.unsubscribe();
      ws.triggerClose(1000);

      expect(sent(ws)[2]).toEqual({ id: subId, type: "complete" });
      expect(ws.close).toHaveBeenCalledWith(1000);
      expect(onError).not.toHaveBeenCalled();
    });

    it("unsubscribe before the ack sends nothing and closes", () => {
      const client = makeClient();
      const sub = client.subscribe("subscription { x }", undefined, {
        onData: () => {},
      });
      const ws = wsInstances[0];

      sub.unsubscribe();

      expect(ws.send).not.toHaveBeenCalled();
      expect(ws.close).toHaveBeenCalledWith(1000);
    });

    it("reports the lost connection when its ping goes unanswered", () => {
      vi.useFakeTimers();
      const client = makeClient();
      const onError = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });

      vi.advanceTimersByTime(45_000);
      expect(sent(ws).at(-1)).toEqual({ type: "ping" });
      expect(onError).not.toHaveBeenCalled();

      vi.advanceTimersByTime(15_000);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0].message).toContain("ping");
      expect(ws.close).toHaveBeenCalled();

      ws.triggerClose(1006);
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it("keeps the subscription when its ping is answered", () => {
      vi.useFakeTimers();
      const client = makeClient();
      const onError = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });

      for (let i = 0; i < 5; i++) {
        vi.advanceTimersByTime(45_000);
        ws.triggerMessage({ type: "pong" });
      }
      vi.advanceTimersByTime(15_000);

      expect(onError).not.toHaveBeenCalled();
      expect(ws.close).not.toHaveBeenCalled();
    });

    it("sends no ping while the server's own pings keep arriving", () => {
      vi.useFakeTimers();
      const client = makeClient();
      const onError = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });

      for (let i = 0; i < 10; i++) {
        vi.advanceTimersByTime(30_000);
        ws.triggerMessage({ type: "ping" });
      }

      expect(sent(ws).some((m) => m.type === "ping")).toBe(false);
      expect(onError).not.toHaveBeenCalled();
    });

    it("carries three subscriptions on one socket and closes it after the last", () => {
      const client = makeClient();
      const subs = ["a", "b", "c"].map((f) =>
        client.subscribe(`subscription { ${f} }`, undefined, {
          onData: () => {},
        }),
      );

      expect(wsInstances).toHaveLength(1);
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const ids = sent(ws)
        .filter((m) => m.type === "subscribe")
        .map((m) => m.id);
      expect(new Set(ids).size).toBe(3);

      subs[0].unsubscribe();
      subs[1].unsubscribe();
      expect(ws.close).not.toHaveBeenCalled();
      subs[2].unsubscribe();
      expect(ws.close).toHaveBeenCalledWith(1000);
      expect(sent(ws).filter((m) => m.type === "complete")).toHaveLength(3);
    });

    it("routes each message to its own subscription by id", () => {
      const client = makeClient();
      const a = vi.fn();
      const b = vi.fn();
      client.subscribe("subscription { a }", undefined, { onData: a });
      client.subscribe("subscription { b }", undefined, { onData: b });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const [idA, idB] = sent(ws)
        .filter((m) => m.type === "subscribe")
        .map((m) => m.id);

      ws.triggerMessage({ id: idB, type: "next", payload: { data: "to b" } });
      ws.triggerMessage({ id: idA, type: "next", payload: { data: "to a" } });

      expect(a.mock.calls).toEqual([["to a"]]);
      expect(b.mock.calls).toEqual([["to b"]]);
    });

    it("subscribes at once when the socket is already acknowledged", () => {
      const client = makeClient();
      client.subscribe("subscription { a }", undefined, { onData: () => {} });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });

      client.subscribe("subscription { b }", { k: 1 }, { onData: () => {} });

      expect(wsInstances).toHaveLength(1);
      expect(sent(ws).at(-1)).toMatchObject({
        type: "subscribe",
        payload: { query: "subscription { b }", variables: { k: 1 } },
      });
      expect(sent(ws).filter((m) => m.type === "connection_init")).toHaveLength(
        1,
      );
    });

    it("keeps the other subscriptions when one errors or completes", () => {
      const client = makeClient();
      const handlers = [0, 1, 2].map(() => ({
        onData: vi.fn(),
        onError: vi.fn(),
        onComplete: vi.fn(),
      }));
      handlers.forEach((h, i) =>
        client.subscribe(`subscription { s${i} }`, undefined, h),
      );
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const ids = sent(ws)
        .filter((m) => m.type === "subscribe")
        .map((m) => m.id);

      ws.triggerMessage({
        id: ids[0],
        type: "error",
        payload: [{ message: "x" }],
      });
      ws.triggerMessage({ id: ids[1], type: "complete" });
      ws.triggerMessage({ id: ids[2], type: "next", payload: { data: 3 } });

      expect(handlers[0].onError).toHaveBeenCalledTimes(1);
      expect(handlers[1].onComplete).toHaveBeenCalledTimes(1);
      expect(handlers[2].onData).toHaveBeenCalledWith(3);
      expect(handlers[2].onError).not.toHaveBeenCalled();
      expect(handlers[2].onComplete).not.toHaveBeenCalled();
      expect(ws.close).not.toHaveBeenCalled();

      ws.triggerMessage({ id: ids[2], type: "error", payload: [] });
      expect(handlers[2].onError).toHaveBeenCalledTimes(1);
      expect(ws.close).toHaveBeenCalledWith(1000);
    });

    it("closes the socket when its last subscription ends by error", () => {
      vi.useFakeTimers();
      const client = makeClient();
      const onError = vi.fn();
      client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      const subId = sent(ws)[1].id;

      ws.triggerMessage({ id: subId, type: "error", payload: [] });
      expect(onError).toHaveBeenCalledTimes(1);
      expect(ws.close).toHaveBeenCalledWith(1000);
      expect(vi.getTimerCount()).toBe(0);

      ws.triggerClose(1000);
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it("opens a new socket under a changed token and keeps the old one for its subscriptions", () => {
      const fetchFn = stubFetch(() => jsonResponse({}));
      const httpClient = createClient(fetchFn as unknown as typeof fetch);
      const config = { httpClient, token: "first" };
      const client = createGraphQLClient(config);
      const onData = vi.fn();
      const old = client.subscribe("subscription { a }", undefined, { onData });
      const oldWs = wsInstances[0];
      oldWs.triggerOpen();
      oldWs.triggerMessage({ type: "connection_ack" });
      const oldId = sent(oldWs)[1].id;

      config.token = "second";
      client.subscribe("subscription { b }", undefined, { onData: () => {} });
      client.subscribe("subscription { c }", undefined, { onData: () => {} });

      expect(wsInstances).toHaveLength(2);
      const newWs = wsInstances[1];
      newWs.triggerOpen();
      expect(sent(newWs)[0]).toEqual({
        type: "connection_init",
        payload: { authorization: "Bearer second" },
      });
      expect(sent(oldWs)[0].payload).toEqual({
        authorization: "Bearer first",
      });
      expect(sent(oldWs).filter((m) => m.type === "subscribe")).toHaveLength(1);

      oldWs.triggerMessage({ id: oldId, type: "next", payload: { data: 1 } });
      expect(onData).toHaveBeenCalledWith(1);
      expect(oldWs.close).not.toHaveBeenCalled();
      old.unsubscribe();
      expect(oldWs.close).toHaveBeenCalledWith(1000);
      expect(newWs.close).not.toHaveBeenCalled();
    });

    it("reports a dropped shared socket to every live subscription once", () => {
      const client = makeClient();
      const errors = [vi.fn(), vi.fn(), vi.fn()];
      const subs = errors.map((onError) =>
        client.subscribe("subscription { x }", undefined, {
          onData: () => {},
          onError,
        }),
      );
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });
      subs[0].unsubscribe();

      ws.triggerClose(4400, "Bad");

      expect(errors[0]).not.toHaveBeenCalled();
      for (const onError of errors.slice(1)) {
        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError.mock.calls[0][0].message).toContain("4400");
      }
    });

    it("opens a new socket for a subscription after the last one closed", () => {
      const client = makeClient();
      const first = client.subscribe("subscription { x }", undefined, {
        onData: () => {},
      });
      first.unsubscribe();
      client.subscribe("subscription { x }", undefined, { onData: () => {} });

      expect(wsInstances).toHaveLength(2);
      wsInstances[0].triggerClose(1000);
      wsInstances[1].triggerOpen();
      expect(sent(wsInstances[1])[0].type).toBe("connection_init");
    });

    it("stops its keep-alive once unsubscribed", () => {
      vi.useFakeTimers();
      const client = makeClient();
      const onError = vi.fn();
      const sub = client.subscribe("subscription { x }", undefined, {
        onData: () => {},
        onError,
      });
      const ws = wsInstances[0];
      ws.triggerOpen();
      ws.triggerMessage({ type: "connection_ack" });

      sub.unsubscribe();
      const before = ws.send.mock.calls.length;
      vi.advanceTimersByTime(120_000);

      expect(ws.send.mock.calls.length).toBe(before);
      expect(onError).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
