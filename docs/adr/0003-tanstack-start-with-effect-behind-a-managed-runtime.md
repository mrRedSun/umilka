# TanStack Start for pages, Effect for everything behind them

The web app uses TanStack Start (React SSR, file routes, server functions) for pages, routing and hydration. Effect v4 owns the domain, application and infrastructure layers: Schema, services, Layers and typed errors. One ManagedRuntime per process bridges into server functions through one module (`rpc.server.ts`) where every server function names a required capability and both ends encode and decode with the same Schema. Effect's HttpApi is used only for the app-to-compile-service protocol. UI is shadcn/ui on Tailwind; the editor is CodeMirror 6.

## Considered options

- Effect HttpApi server with React SSR rendered by Effect handlers and islands hydrated in the browser. One runtime and one middleware and error model from socket to SQLite, and less JavaScript on prose pages. It lost on reliability through ownership: the SSR document, the asset manifest, island hydration, routing and the dev loop (600 to 900 lines) would be ours to build and maintain, navigation would be full page loads, and `effect/http-api` is marked unstable in effect 4.2.1. Lesson pages are mostly interactive (editor, runtime, quiz), so islands save little.

## Consequences

- Two runtimes meet at one bridge. Application services never see TanStack types, so replacing Start means rewriting routes and the bridge, not services.
- Switch to the Effect HttpApi alternative if Start's churn becomes a recurring cost, or if the bridge starts needing per-function exceptions.
