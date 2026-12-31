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

// 득점 기록 (Highlightly)
const HKEY = process.env.HIGHLIGHTLY_KEY;
const HL = {
  PL: ['Premier League', 'England'], PD: ['La Liga', 'Spain'], SA: ['Serie A', 'Italy'],
  BL1: ['Bundesliga', 'Germany'], FL1: ['Ligue 1', 'France']
};
const days = {}, goals = {};

async function hl(url) {
  const r = await fetch('https://soccer.highlightly.net' + url, { headers: { 'x-rapidapi-key': HKEY } });
  if (!r.ok) throw new Error('Highlightly ' + r.status);
  return r.json();
}
const words = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
const similar = (a, b) => words(a).some(x => words(b).some(y => x.slice(0, 5) === y.slice(0, 5)));

const ids = {}, lineups = {}, tables = {};

async function findMatch(league, id) {
  const m = cache[league] && cache[league].data.matches.find(x => String(x.id) === id);
  if (!m) return null;
  if (ids[id]) return { m, hid: ids[id] };
  const date = m.utcDate.slice(0, 10);
  const key = league + date;
  if (!days[key]) {
    const q = new URLSearchParams({ date, leagueName: HL[league][0], countryName: HL[league][1] });
    days[key] = (await hl('/matches?' + q)).data;
  }
  const score = m.score.fullTime.home + ' - ' + m.score.fullTime.away;
  const found = days[key]
    .filter(x => x.state.score.current === score && Math.abs(new Date(x.date) - new Date(m.utcDate)) < 3 * 3600000)
    .map(x => ({ x, n: [[m.homeTeam, x.homeTeam], [m.awayTeam, x.awayTeam]]
      .filter(([a, b]) => similar(a.name + ' ' + a.shortName, b.name)).length }))
    .filter(c => c.n > 0).sort((a, b) => b.n - a.n)[0];
  if (!found) return null;
  ids[id] = found.x.id;
  return { m, hid: found.x.id };
}

app.get('/goals/:league/:id', async (req, res) => {
  const { league, id } = req.params;
  if (!HL[league]) return res.sendStatus(404);
  if (goals[id]) return res.json(goals[id]);
  try {
    const found = await findMatch(league, id);
    if (!found) return res.sendStatus(404);
    const events = await hl('/events/' + found.hid);
    const list = events.filter(e => ['Goal', 'Penalty', 'Own Goal'].includes(e.type))
      .map(e => ({ time: e.time, type: e.type, player: e.player, team: e.team.name }));
    const total = found.m.score.fullTime.home + found.m.score.fullTime.away;
    if (list.length === total) goals[id] = list;
    res.json(list);
  } catch (e) {
    console.error(e.message);
    res.sendStatus(502);
  }
});

app.get('/lineups/:league/:id', async (req, res) => {
  const { league, id } = req.params;
  if (!HL[league]) return res.sendStatus(404);
  if (lineups[id]) return res.json(lineups[id]);
  try {
    const found = await findMatch(league, id);
    if (!found) return res.sendStatus(404);
    const data = await hl('/lineups/' + found.hid);
    const player = p => ((p.number ?? p.shirtNumber ?? '') + ' ' + p.name).trim();
    const teams = [data.homeTeam, data.awayTeam].map(t => ({
      name: t.name, formation: t.formation,
      start: (t.initialLineup || []).flat().map(player),
      bench: (t.substitutes || []).map(player)
    }));
    if (teams.every(t => t.start.length)) lineups[id] = teams;
    res.json(teams);
  } catch (e) {
    console.error(e.message);
    res.sendStatus(502);
  }
});

app.get('/standings/:league', async (req, res) => {
  const code = req.params.league;
  if (!LEAGUES.includes(code)) return res.sendStatus(404);
  const hit = tables[code];
  if (hit && Date.now() - hit.time < 10 * 60 * 1000) return res.json(hit.data);
  try {
    const r = await fetch(`https://api.football-data.org/v4/competitions/${code}/standings`,
      { headers: { 'X-Auth-Token': KEY } });
    if (!r.ok) return res.sendStatus(r.status);
    const json = await r.json();
    const data = json.standings.find(t => t.type === 'TOTAL').table;
    tables[code] = { time: Date.now(), data };
    res.json(data);
  } catch (e) {
    res.sendStatus(502);
  }
});

app.listen(process.env.PORT || 3000);
