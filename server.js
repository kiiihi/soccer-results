const express = require('express');
const path = require('path');
const app = express();
const KEY = process.env.API_KEY;
const LEAGUES = ['PL', 'PD', 'SA', 'BL1', 'FL1'];
const cache = {};

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/icon.png', (req, res) => res.sendFile(path.join(__dirname, 'icon.png')));

app.get('/matches/:league', async (req, res) => {
  const code = req.params.league;
  if (!LEAGUES.includes(code)) return res.sendStatus(404);
  const hit = cache[code];
  if (hit && Date.now() - hit.time < 10 * 60 * 1000) return res.json(hit.data);
  try {
    const r = await fetch(`https://api.football-data.org/v4/competitions/${code}/matches?status=FINISHED`,
      { headers: { 'X-Auth-Token': KEY } });
    if (!r.ok) return res.sendStatus(r.status);
    const data = await r.json();
    cache[code] = { time: Date.now(), data };
    res.json(data);
  } catch (e) {
    res.sendStatus(502);
  }
});

app.listen(process.env.PORT || 3000);
