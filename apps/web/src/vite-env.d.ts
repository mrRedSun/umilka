/// <reference types="vite/client" />

/** CHANGELOG.md, read and checked by the build (vite.config.ts). For the server's half alone. */
declare module "virtual:changelog" {
  export const changelog: import("../scripts/changelog.ts").Changelog
}
