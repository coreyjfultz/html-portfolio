// For checking the node:sqlite stand-in: the server's own tests, run on SQLite WebAssembly.
import init from '@sqlite.org/sqlite-wasm';
import { setSqlite3, DatabaseSync, StatementSync } from '../shims/sqlite.js';
setSqlite3(await init());
export { DatabaseSync, StatementSync };
export default { DatabaseSync, StatementSync };
