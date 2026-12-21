# @lyeve-labs/client-graphql

GraphQL client for LyEve Core. Queries, mutations, and subscriptions over
WebSocket.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org)

```bash
pnpm add @lyeve-labs/client @lyeve-labs/client-graphql
```

```ts
import { createClient } from "@lyeve-labs/client";
import { createGraphQLClient } from "@lyeve-labs/client-graphql";

const http = createClient(fetch, { Authorization: "Bearer <token>" });
const gql = createGraphQLClient({
  httpClient: http,
  baseUrl: "http://localhost:3002",
});

const { data } = await gql.query(`{ articles(limit: 10) { id title } }`);
```

Query, mutate, subscribe. One client, all three operations.

---

## What's in the box

- **Queries:** typed `query<T>(query, variables?)` over HTTP POST.
- **Mutations:** typed `mutate<T>(mutation, variables?)` over HTTP POST.
- **Subscriptions:** `subscribe<T>(query, variables, handlers)` over WebSocket
  using the `graphql-transport-ws` protocol.
- **Thin layer:** HTTP goes through `@lyeve-labs/client`. Its headers carry the
  auth, a failed request throws its `ApiError`, and a request stops after 15
  seconds.

## Requirements

- **Node 24** or newer
- **[@lyeve-labs/client](https://www.npmjs.com/package/@lyeve-labs/client)** `>=0.2.1`

## Install

```bash
pnpm add @lyeve-labs/client @lyeve-labs/client-graphql
# or npm install @lyeve-labs/client @lyeve-labs/client-graphql
# or yarn add @lyeve-labs/client @lyeve-labs/client-graphql
```

## Use

The engine generates the GraphQL schema from your content schemas. Only
schemas whose transports allow GraphQL appear. A content schema named
`articles` gets these fields:

- the list query `articles(limit, offset, where)`, which returns 50 rows by
  default and 500 at most
- the single-record query `article(id)`
- the mutations `createArticles(input)`, `updateArticles(id, input)` and
  `deleteArticles(id)`

The single-record query drops the final `s` of a name that reads as a plural.
Any other name gains `_one`, so `news` gives `news_one` and `blog_post` gives
`blog_post_one`. Type names are PascalCase, so `blog_post` gives
`createBlogPost`.

Queries and mutations work from Node and from a browser:

```ts
import { createClient } from "@lyeve-labs/client";
import { createGraphQLClient } from "@lyeve-labs/client-graphql";

const http = createClient(fetch, { Authorization: "Bearer <token>" });
const gql = createGraphQLClient({
  httpClient: http,
  baseUrl: "http://localhost:3002",
});

interface Article {
  id: string;
  title: string;
}

// Query
const { data, errors } = await gql.query<{ articles: Article[] }>(
  `{ articles(limit: 10) { id title } }`,
);

// Mutation
const created = await gql.mutate<{ createArticles: Article }>(
  `mutation ($input: ArticlesInput!) { createArticles(input: $input) { id title } }`,
  { input: { title: "Hello" } },
);
console.log(created.data);
// { createArticles: { id: "7349df71-...", title: "Hello" } }
```

A GraphQL error, such as a field the schema does not have, arrives in `errors`
with `data` set to `null`. An HTTP failure throws instead: a missing or wrong
token throws an `ApiError` with status 401.

### Subscriptions

The engine authenticates a subscription socket when it opens, from the session
cookie. It accepts the socket only from the API's own origin or from one listed
in `CORS_ORIGINS`. A browser cannot set headers on a WebSocket, so
subscriptions run in a browser that holds that cookie:

1. Serve the page from the API's origin, or from an origin on the same site
   that `CORS_ORIGINS` lists. The session cookie is not sent across sites.
2. Sign the user in from that page with `POST /api/admin/auth/login`. The
   browser keeps the session cookie the engine sets. From another origin, the
   request needs `credentials: "include"`, or the browser drops the cookie.
3. Create the client with `baseUrl` set to the API origin and no `token`, then
   subscribe:

   ```ts
   const sub = gql.subscribe<{
     contentChanged: { schema: string; action: string; recordId: string };
   }>(
     `subscription { contentChanged(schema: "articles") { schema action recordId } }`,
     {},
     {
       onData: (ev) => console.log("change:", ev.contentChanged),
       onError: (err) => console.error(err.message),
     },
   );
   ```

4. Create an article. The console prints `change:` and an object whose
   `schema` is `articles`, whose `action` is `create` and whose `recordId` is
   the new article's id.
5. Call `sub.unsubscribe()` when the page no longer needs the changes.

From Node there is no session cookie, so the engine refuses the socket and
`onError` receives `WebSocket error`. Against engine v0.67.0, leave `token`
unset: the engine refuses a token in `connection_init` and closes the socket
with code 4403.

The subscription root also carries `schemaChanged { schema action timestamp }`.

Every subscription of one client shares one WebSocket. The first subscription
opens it and the socket closes once the last one ends. Each subscription has
its own id on the socket, so an `error` or a `complete` for one ends that
subscription and leaves the others running. A subscription made after the
`token` in the config changed opens a new socket under the new token. The
subscriptions already running stay on the old socket until they end.

A subscription that ends without a `complete` from the server calls `onError`
once. That happens on a close the app did not ask for (with its code and
reason), a transport error, or a connection that answers nothing for 60
seconds. When the shared
socket ends that way, every live subscription hears it. Nothing reaches the
handlers after that, and the app subscribes again to resume.

## API

| Method                                            | Description                                                                  |
| ------------------------------------------------- | ---------------------------------------------------------------------------- |
| `query<T>(query, variables?)`                     | GraphQL query via `POST /api/v1/graphql`                                     |
| `mutate<T>(mutation, variables?)`                 | GraphQL mutation via `POST /api/v1/graphql`                                  |
| `subscribe<T>(subscription, variables, handlers)` | Subscribe over WebSocket (`graphql-transport-ws`). Returns `{ unsubscribe }` |

`handlers` takes `onData`, and optionally `onError` and `onComplete`.
`onComplete` runs when the server ends the subscription with `complete`.

### Config

| Option       | Description                                                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `httpClient` | The `@lyeve-labs/client` instance queries and mutations go through. Its headers carry the auth for HTTP.                                                                         |
| `baseUrl`    | Origin prefixed to the fixed paths `/api/v1/graphql` and `/api/v1/graphql/ws`. Default `""` (relative). Subscriptions derive the `ws:` URL from it, so set it to the API origin. |
| `token`      | Bearer token sent in the WebSocket `connection_init` payload. Engine v0.67.0 refuses it with close code 4403, so leave it unset there and let the session cookie authenticate.   |

## Local development

```bash
pnpm install            # install dependencies
pnpm test               # run unit tests
pnpm check              # type-check
pnpm build              # version check, tsup, publint -> dist/
```

## Project layout

```
src/
  client.ts          # GraphQLClient and createGraphQLClient
  index.ts           # public API
scripts/             # checks the build runs
tests/               # vitest test suite
```

## Versioning

`@lyeve-labs/client-graphql` follows [SemVer](https://semver.org). While under `1.0`,
breaking changes bump the **minor** version. Additive changes bump the **patch**.
Every release is logged in [`CHANGELOG.md`](CHANGELOG.md).

## Contributing

Bug reports and feature requests are welcome. See
[`CONTRIBUTING.md`](CONTRIBUTING.md) for the development setup and conventions.

## License

MIT. See [`LICENSE`](LICENSE).
