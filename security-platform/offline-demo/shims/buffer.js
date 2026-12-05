// Node's Buffer for the browser, plus the base64url encoding the server uses for tokens.
import { Buffer } from 'buffer';

if (!Buffer.__base64url) {
  const toString = Buffer.prototype.toString;
  Buffer.prototype.toString = function (enc, ...rest) {
    if (enc === 'base64url') return toString.call(this, 'base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return toString.call(this, enc, ...rest);
  };
  const from = Buffer.from;
  Buffer.from = function (v, enc, ...rest) {
    if (enc === 'base64url' && typeof v === 'string') return from.call(this, v.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    return from.call(this, v, enc, ...rest);
  };
  const isEncoding = Buffer.isEncoding;
  Buffer.isEncoding = e => e === 'base64url' || isEncoding(e);
  Buffer.__base64url = true;
}
export { Buffer };
export default { Buffer };
