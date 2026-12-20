// Preloaded (`node -r`) by the suite mode: Node's resolver does not know that `*.localhost` is the loopback, which every
// browser and curl know. Only the lookup is taught that, so the tests keep the public address of each app.
const dns = require('node:dns');
const lookup = dns.lookup;
dns.lookup = (host, options, callback) => {
  if (typeof options === 'function') [options, callback] = [{}, options];
  if (!/\.localhost$/.test(host)) return lookup(host, options, callback);
  const family = typeof options === 'number' ? options : (options?.family ?? 0);
  if (options?.all) return callback(null, [{ address: '127.0.0.1', family: 4 }]);
  return callback(null, '127.0.0.1', family === 6 ? 6 : 4);
};
