// A tiny stand-in for Open-Meteo, so e2e tests never depend on the real service.
// Serves /v1/search (geocoding) and /v1/forecast with fixed, plausible data.
import { createServer } from 'node:http';

const PORT = Number(process.env.FAKE_OPEN_METEO_PORT ?? 5175);

const json = (res, body) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/health') return json(res, { ok: true });
  if (url.pathname === '/v1/search') {
    const fold = (v) =>
      v
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase();
    const q = fold(url.searchParams.get('name') ?? '');
    const all = [
      {
        name: 'Zürich',
        admin1: 'Zurich',
        country: 'Switzerland',
        latitude: 47.36667,
        longitude: 8.55,
      },
      {
        name: 'Zug',
        admin1: 'Zug',
        country: 'Switzerland',
        latitude: 47.17242,
        longitude: 8.51745,
      },
    ];
    return json(res, {
      results: all.filter((p) => fold(p.name).startsWith(q)),
    });
  }
  if (url.pathname === '/v1/forecast') {
    const day = url.searchParams.get('start_date');
    const hours = Array.from({ length: 24 }, (_, h) => h);
    return json(res, {
      daily: {
        weather_code: [61],
        temperature_2m_max: [7.2],
        temperature_2m_min: [2.6],
        precipitation_sum: [3.4],
        precipitation_probability_max: [80],
      },
      hourly: {
        time: hours.map((h) => `${day}T${String(h).padStart(2, '0')}:00`),
        temperature_2m: hours.map((h) => 2.6 + (h / 23) * 4.6),
        weather_code: hours.map((h) => (h < 12 ? 3 : 61)),
        precipitation_probability: hours.map((h) => (h < 12 ? 0 : 80)),
      },
    });
  }
  res.writeHead(404);
  res.end();
}).listen(PORT);
