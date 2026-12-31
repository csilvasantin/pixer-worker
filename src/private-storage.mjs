// El bucket de Stock es público. Todo lo que está bajo private/ vive en un bucket sin acceso público.
export function withPrivateStorage(env) {
  if (!env?.PRIVATE_IDEAS_BUCKET || !env?.STOCK_BUCKET) return env;
  const pub = env.STOCK_BUCKET;
  const priv = env.PRIVATE_IDEAS_BUCKET;
  const isPrivate = key => String(key || '').startsWith('private/');
  const pick = key => isPrivate(key) ? priv : pub;
  const wrapped = new Proxy(pub, {
    get(target, prop) {
      if (['get', 'head', 'put', 'createMultipartUpload'].includes(prop)) {
        return (key, ...args) => {
          const b = pick(key);
          return b[prop](key, ...args);
        };
      }
      if (prop === 'delete') {
        return async keys => {
          const list = Array.isArray(keys) ? keys : [keys];
          const privateKeys = list.filter(isPrivate);
          const publicKeys = list.filter(k => !isPrivate(k));
          await Promise.all([
            privateKeys.length ? priv.delete(privateKeys) : null,
            publicKeys.length ? pub.delete(publicKeys) : null,
          ]);
        };
      }
      if (prop === 'list') {
        return (options = {}) => (isPrivate(options?.prefix) ? priv : pub).list(options);
      }
      if (prop === 'resumeMultipartUpload') {
        return (key, ...args) => pick(key).resumeMultipartUpload(key, ...args);
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  // Conserva la identidad por objeto de entorno para no repetir llamadas a proveedores.
  const cached = cache.get(env);
  if (cached) return cached;
  const next = Object.create(env);
  Object.defineProperty(next, 'STOCK_BUCKET', { value: wrapped, enumerable: true });
  cache.set(env, next);
  return next;
}
const cache = new WeakMap();
