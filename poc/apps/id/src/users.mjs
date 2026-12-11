// The demo directory. Password `demo` for everyone: DEMO ONLY, written down in the README.
export const ORG = 'acme';
export const PASSWORD = 'demo';

export const USERS = [
  { id: 'alice', name: 'Alice Martin', email: 'alice@acme.example' },
  { id: 'bob', name: 'Bob Durand', email: 'bob@acme.example' },
  { id: 'carol', name: 'Carol Petit', email: 'carol@acme.example' },
];

export const findUser = (id) => USERS.find((u) => u.id === id);

export function authenticate(username, password) {
  const user = findUser(
    String(username ?? '')
      .trim()
      .toLowerCase(),
  );
  return user && password === PASSWORD ? user : null;
}
