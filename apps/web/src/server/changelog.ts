/**
 * CHANGELOG.md as data. From a checkout it is read here. The build puts the data itself in the place of this
 * module (vite.config.ts), because the image does not have the file.
 */
import { loadChangelog } from "../../scripts/changelog-file.ts"

export const changelog = loadChangelog()
