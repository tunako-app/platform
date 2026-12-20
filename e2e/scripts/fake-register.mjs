// A FAKE public company register, for the suite only: it answers CRM's on-demand lookup (the shape of the French
// "recherche d'entreprises" service) for any nine-digit SIREN with one invented company, and nothing else.
import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 5161);

createServer((req, res) => {
  const u = new URL(req.url, 'http://fake');
  res.setHeader('content-type', 'application/json');
  if (u.pathname === '/api/health') return res.end('{"ok":true}');
  const siren = u.searchParams.get('q') ?? '';
  if (u.pathname !== '/search' || !/^\d{9}$/.test(siren)) return res.end(JSON.stringify({ results: [] }));
  res.end(
    JSON.stringify({
      results: [
        {
          siren,
          nom_complet: 'Verdier Menuiseries (faux registre)',
          nature_juridique: 'SARL',
          activite_principale: '16.23Z',
          siege: {
            numero_voie: '12',
            type_voie: 'rue',
            libelle_voie: 'des Tilleuls',
            code_postal: '69003',
            libelle_commune: 'Lyon',
          },
        },
      ],
    }),
  );
}).listen(port, process.env.HOST ?? '127.0.0.1');
