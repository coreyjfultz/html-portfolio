// node:http: the server's request handler is kept and called directly by the service worker.
export function createServer(handler) { return { handler, listen() {}, close(cb) { cb?.(); }, closeIdleConnections() {} }; }
export const STATUS_CODES = {};
export default { createServer, STATUS_CODES };
