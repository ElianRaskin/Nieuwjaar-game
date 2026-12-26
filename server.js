// De Grote Jaarafrekening: spelserver. Alle spellogica zit in dit bestand.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const express = require('express');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const POORT = Number(process.env.PORT) || 3000;
const MEDIA = path.join(__dirname, 'media');
const KLEUREN = ['#F2594B', '#45A5F5', '#B983F0', '#FF9A3D', '#3CC48D', '#F07BB4', '#2EC5CE', '#D8C84A', '#8F8BFF', '#DDE3F2'];
const FOTO = /\.(jpe?g|png|gif|webp|avif)$/i;
const VIDEO = /\.(mp4|m4v|mov|webm)$/i;

// ---------- Netwerk ----------
function lokaalAdres() {
  if (process.env.IP) return process.env.IP;
  const lijst = Object.entries(os.networkInterfaces())
    .filter(([naam]) => !/^(utun|docker|br-|veth|vmnet|bridge|vEthernet|VirtualBox|tailscale)/i.test(naam))
    .flatMap(([, a]) => a)
    .filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
  const rang = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3);
  return lijst.sort((a, b) => rang(a) - rang(b))[0] || 'localhost';
}
const isLaptop = (adres) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(adres);
const alleenLaptop = (req, res, next) =>
  isLaptop(req.socket.remoteAddress) ? next() : res.status(403).send('Enkel te openen op de laptop zelf.');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const pub = (f) => path.join(__dirname, 'public', f);

app.get('/', (req, res) => res.sendFile(pub('speler.html')));
// Vragen en media zijn enkel zichtbaar op de laptop, zodat niemand kan spieken.
app.get(['/tv', '/tv.html'], alleenLaptop, (req, res) => res.sendFile(pub('tv.html')));
app.use('/media', alleenLaptop, express.static(MEDIA));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// ---------- Vragen laden en controleren ----------
let quiz, waarschuwingen;
function laadQuiz() {
  const w = [];
  let q;
  // Eigen vragen staan in vragen.json (niet in git). Zonder dat bestand start het voorbeeld.
  const bestand = fs.existsSync(path.join(__dirname, 'vragen.json')) ? 'vragen.json' : 'vragen.voorbeeld.json';
  try {
    q = JSON.parse(fs.readFileSync(path.join(__dirname, bestand), 'utf8'));
  } catch (e) {
    waarschuwingen = [bestand + ' kan niet gelezen worden: ' + e.message];
    quiz = quiz || { titel: 'De Grote Jaarafrekening', vrienden: [], rondes: [], instellingen: {} };
    return;
  }
  q.instellingen = { drinken: true, voorlezen: true, secondenAntwoord: 20, secondenLeugen: 75, secondenStemmen: 30, secondenVolgorde: 45, ...q.instellingen };
  q.vrienden = q.vrienden || [];
  q.rondes = (q.rondes || []).map((r) => ({
    ...r,
    vragen: (r.vragen || []).filter((v, i) => {
      const waar = `${r.titel}, vraag ${i + 1}`;
      const fout = (t) => (w.push(`${waar}: ${t} Deze vraag wordt overgeslagen.`), false);
      if (!['foto', 'video', 'quote', 'titel', 'volgorde', 'wie', 'biecht', 'gedacht'].includes(r.type)) return fout(`onbekend type "${r.type}".`);
      const bestaat = (f) => fs.existsSync(path.join(MEDIA, f));
      if (r.type === 'volgorde') {
        if (!(v.fotos?.length >= 3)) return fout('"fotos" heeft minstens 3 beelden nodig.');
        const weg = v.fotos.find((f) => !f.bestand || !FOTO.test(f.bestand) || !bestaat(f.bestand));
        return weg ? fout(`media/${weg.bestand} bestaat niet of is geen JPG/PNG.`) : true;
      }
      if (['titel', 'wie', 'biecht', 'gedacht'].includes(r.type)) {
        if (r.type === 'gedacht' && !(v.opties?.length >= 2)) return fout('"opties" heeft minstens 2 keuzes nodig.');
        if (r.type !== 'titel' && !v.vraag) return fout('"vraag" ontbreekt.');
        if (r.type === 'titel' && !v.bestand) return fout('"bestand" ontbreekt.');
        if (v.bestand && (!bestaat(v.bestand) || !(FOTO.test(v.bestand) || VIDEO.test(v.bestand)))) return fout(`media/${v.bestand} bestaat niet of heeft een formaat dat de browser niet toont.`);
        return true;
      }
      if (!v.antwoord) return fout('"antwoord" ontbreekt.');
      if (r.type === 'quote') { v.opties = v.opties || q.vrienden; if (!v.quote) return fout('"quote" ontbreekt.'); }
      if (r.type !== 'video' && !(v.opties || []).includes(v.antwoord)) return fout(`antwoord "${v.antwoord}" staat niet letterlijk tussen de opties.`);
      if (r.type !== 'quote') {
        if (!v.bestand) return fout('"bestand" ontbreekt.');
        if (!fs.existsSync(path.join(MEDIA, v.bestand))) return fout(`media/${v.bestand} bestaat niet.`);
        if (!(r.type === 'foto' ? FOTO : VIDEO).test(v.bestand)) return fout(`${v.bestand} is geen formaat dat de browser toont. Gebruik JPG, PNG of MP4.`);
      }
      if (r.type === 'video' && !(v.stopOp > 0)) return fout('"stopOp" (in seconden) ontbreekt.');
      return true;
    }),
  })).filter((r) => r.vragen.length);
  quiz = q;
  waarschuwingen = w;
}
const mediaUrl = (f) => '/media/' + f.split(/[\\/]/).map(encodeURIComponent).join('/');
function aftermovie() {
  const uitQuiz = quiz.rondes.flatMap((r) => r.vragen).flatMap((v) => [v.bestand, ...(v.fotos || []).map((f) => f.bestand)]).filter(Boolean);
  let extra = [];
  try { extra = fs.readdirSync(path.join(MEDIA, 'aftermovie')).sort().map((f) => 'aftermovie/' + f); } catch {}
  return [...new Set([...extra, ...uitQuiz])]
    .filter((f) => FOTO.test(f) || VIDEO.test(f))
    .map((f) => ({ url: mediaUrl(f), video: VIDEO.test(f) }));
}

// ---------- Speltoestand ----------
const spelers = new Map(); // id -> speler
let S = { fase: 'lobby', r: 0, v: 0 };
let klok = null;
let adres = '';
let qr = '';

const ronde = () => quiz.rondes[S.r];
const vraag = () => ronde()?.vragen[S.v];
const actief = () => [...spelers.values()].filter((s) => s.online);
const schud = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const kies = (a) => a[Math.floor(Math.random() * a.length)];
const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

function naarFase(fase, seconden, extra = {}) {
  clearTimeout(klok);
  S = { ...S, fase, start: Date.now(), einde: seconden ? Date.now() + seconden * 1000 : null, duur: seconden || null, ...extra };
  if (seconden) klok = setTimeout(verder, seconden * 1000 + 400);
  stuur();
}

function startVraag() {
  const basis = { antwoorden: {}, leugens: {}, stemmen: {}, keuzes: null, uitslag: null, gaven: [], biechten: null, bi: 0 };
  for (const s of spelers.values()) mag(s);
  if (ronde().type === 'video') naarFase('clip', null, basis);
  else if (['titel', 'biecht'].includes(ronde().type)) naarFase('leugen', quiz.instellingen.secondenLeugen, basis);
  else if (ronde().type === 'volgorde') naarFase('volgorde', quiz.instellingen.secondenVolgorde, { ...basis, keuzes: schud(vraag().fotos.map((f, i) => ({ ...f, i }))) });
  else if (ronde().type === 'gedacht') naarFase('stemmen', quiz.instellingen.secondenStemmen, { ...basis, keuzes: vraag().opties.map((tekst, i) => ({ tekst, van: [], i })) });
  else if (ronde().type === 'wie') naarFase('stemmen', quiz.instellingen.secondenStemmen, { ...basis, keuzes: actief().map((s, i) => ({ tekst: s.naam, van: [], speler: s.id, i })) });
  else naarFase('vraag', quiz.instellingen.secondenAntwoord, { ...basis, keuzes: schud(vraag().opties) });
}

// "Verder" is de spatiebalk op de laptop, maar ook wat er gebeurt als de tijd om is.
function verder() {
  switch (S.fase) {
    case 'lobby':
      if (!actief().length || !quiz.rondes.length) return;
      return naarFase('intro', null, { r: 0, v: 0 });
    case 'intro': return startVraag();
    case 'vraag': return telAntwoorden();
    case 'volgorde': return telVolgorde();
    case 'clip': return naarFase('leugen', quiz.instellingen.secondenLeugen);
    case 'leugen': return maakStemlijst();
    case 'stemmen': return telStemmen();
    case 'onthulling': return naarFase('uitslag');
    case 'uitslag':
      if (S.biechten && S.bi + 1 < S.biechten.length) return toonBiecht(S.bi + 1);
      return tussenVraag();
    case 'stand': return naarFase('intro', null, { r: S.r + 1, v: 0 });
    case 'finale': return naarFase('aftermovie', null, { films: aftermovie() });
    case 'aftermovie': return naarFase('finale');
  }
}

function tussenVraag() {
  if (S.v + 1 < ronde().vragen.length) { S.v++; return startVraag(); }
  return S.r + 1 < quiz.rondes.length ? tussenstand('stand') : tussenstand('finale');
}
const mag = (s) => { s.straf = false; s.winst = 0; s.geven = 0; };
function straf(s) { s.straf = true; } // deze speler neemt een slok


// Elke tussenstand: de laatste drinkt, de eerste deelt een slok uit.
function tussenstand(fase) {
  const wie = actief(), p = wie.map((s) => s.punten), hoog = Math.max(...p), laag = Math.min(...p);
  for (const s of spelers.values()) mag(s);
  for (const s of wie) {
    if (hoog === laag || s.punten === laag) straf(s);
    else if (s.punten === hoog) s.geven = 1;
  }
  naarFase(fase, null, { gaven: [], standRegel: { gelijk: hoog === laag, laatste: wie.filter((s) => s.punten === laag).map((s) => s.naam), eerste: wie.filter((s) => s.punten === hoog).map((s) => s.naam) }, ...(fase === 'finale' && { awards: awards() }) });
}

function telVolgorde() {
  const n = vraag().fotos.length, rijen = [];
  for (const s of spelers.values()) {
    mag(s);
    const a = S.antwoorden[s.id];
    const goed = a ? a.keuze.filter((k, plek) => S.keuzes[k].i === plek).length : 0;
    s.winst = goed * 250; s.punten += s.winst;
    if (goed === n) { s.stats.juist++; s.stats.ms += a.ms; s.geven = 1; }
    else if (s.online && goed < n / 2) s.stats.fout++;
    if (s.online || a) rijen.push({ naam: s.naam, goed });
  }
  rijen.sort((a, b) => b.goed - a.goed);
  naarFase('uitslag', null, { uitslag: { ...straffen(), rijen, van: n } });
}
const straffen = () => ({ drinkt: [...spelers.values()].filter((s) => s.straf).map((s) => s.naam), deeltUit: [...spelers.values()].filter((s) => s.geven).map((s) => ({ naam: s.naam, slokken: s.geven })) });

function telAntwoorden() {
  const juist = [];
  for (const s of spelers.values()) {
    mag(s);
    const a = S.antwoorden[s.id];
    if (a && a.keuze === vraag().antwoord) {
      s.winst = 500 + Math.round(500 * Math.max(0, 1 - a.ms / (S.duur * 1000)));
      s.punten += s.winst; s.stats.juist++; s.stats.ms += a.ms;
      juist.push({ s, ms: a.ms });
    } else if (s.online) s.stats.fout++;
  }
  juist.sort((a, b) => a.ms - b.ms);
  if (juist.length) juist[0].s.geven = 1;
  naarFase('uitslag', null, {
    uitslag: { ...straffen(),
      gekozen: S.keuzes.map((k) => ({ tekst: k, juist: k === vraag().antwoord, namen: Object.entries(S.antwoorden).filter(([, a]) => a.keuze === k).map(([id]) => spelers.get(id)?.naam).filter(Boolean) })) },
  });
}

// Biecht: een paar anonieme antwoorden komen een voor een op tv. Wie schreef het?
function toonBiecht(bi) {
  for (const s of spelers.values()) mag(s);
  const wie = [...spelers.values()].filter((s) => s.online || s.id === S.biechten[bi].id);
  naarFase('stemmen', quiz.instellingen.secondenStemmen, { bi, stemmen: {}, gaven: [], uitslag: null, keuzes: wie.map((s, i) => ({ tekst: s.naam, van: [], speler: s.id, i })) });
}
function telBiecht() {
  const dader = spelers.get(S.biechten[S.bi].id);
  let fout = 0, juist = 0;
  for (const s of spelers.values()) {
    if (s === dader) continue;
    const k = S.keuzes[S.stemmen[s.id]];
    if (k && k.speler === dader?.id) { s.winst = 500; juist++; }
    else if (s.online) fout++;
  }
  if (dader) { dader.winst = 200 * fout; if (fout > juist) dader.geven = 1; else straf(dader); }
  for (const s of spelers.values()) s.punten += s.winst;
  naarFase('uitslag', null, { uitslag: { ...straffen(), dader: dader?.naam || 'Iemand die al weg is' } });
}

function maakStemlijst() {
  if (ronde().type === 'biecht') {
    const biechten = schud(Object.entries(S.leugens)).slice(0, vraag().aantal || 3).map(([id, tekst]) => ({ id, tekst })).filter((x) => spelers.has(x.id));
    if (!biechten.length) return tussenVraag();
    S.biechten = biechten;
    return toonBiecht(0);
  }
  const lijst = ronde().type === 'titel' ? new Map() : new Map([[norm(vraag().antwoord), { tekst: vraag().antwoord, echt: true, van: [] }]]);
  for (const [id, tekst] of Object.entries(S.leugens)) {
    const k = norm(tekst) || tekst;
    if (lijst.has(k)) lijst.get(k).van.push(id); else lijst.set(k, { tekst, van: [id] });
  }
  // Te weinig leugens? Dan vullen de afleiders uit vragen.json aan tot vier keuzes.
  for (const t of vraag().afleiders || []) if (lijst.size < 4 && !lijst.has(norm(t))) lijst.set(norm(t), { tekst: t, van: [] });
  if (!lijst.size) return telStemmen();
  naarFase('stemmen', quiz.instellingen.secondenStemmen, { keuzes: schud([...lijst.values()]).map((k, i) => ({ ...k, i })) });
}

// Titels en "wie van ons" hebben geen juist antwoord: hier beslist de groep.
function telGroep() {
  const perKeuze = (S.keuzes || []).map((k) => ({ ...k, stemmers: Object.entries(S.stemmen).filter(([, i]) => i === k.i).map(([id]) => spelers.get(id)).filter(Boolean) }));
  const max = Math.max(0, ...perKeuze.map((k) => k.stemmers.length));
  const top = max ? perKeuze.filter((k) => k.stemmers.length === max) : [];
  if (ronde().type === 'titel') {
    for (const k of perKeuze) for (const id of k.van) { const s = spelers.get(id); if (s) { s.winst += 300 * k.stemmers.length; if (top.includes(k)) { s.geven = 1; s.stats.titels++; } } }
  } else if (ronde().type === 'gedacht') {
    // Zelfde gedacht: de grootste groep scoort, wie helemaal alleen staat drinkt.
    if (max > 1) for (const k of perKeuze) {
      if (top.includes(k)) for (const x of k.stemmers) x.winst = 500;
      else if (k.stemmers.length === 1) straf(k.stemmers[0]);
    }
  } else {
    for (const k of top) { const s = spelers.get(k.speler); if (s) { straf(s); s.stats.gekozen++; } for (const x of k.stemmers) x.winst = 300; }
  }
  for (const s of spelers.values()) s.punten += s.winst;
  perKeuze.sort((a, b) => b.stemmers.length - a.stemmers.length);
  naarFase('uitslag', null, { uitslag: { ...straffen(), winnaars: ronde().type === 'gedacht' && max < 2 ? [] : top.map((k) => k.tekst),
    gekozen: perKeuze.map((k) => ({ tekst: k.tekst, juist: top.includes(k), van: k.van.map((id) => spelers.get(id)?.naam).filter(Boolean), namen: k.stemmers.map((s) => s.naam) })) } });
}

function telStemmen() {
  for (const s of spelers.values()) mag(s);
  if (ronde().type === 'biecht') return telBiecht();
  if (ronde().type !== 'video') return telGroep();
  for (const s of spelers.values()) {
    const k = S.keuzes[S.stemmen[s.id]];
    if (k?.echt) { s.winst += 1000; s.stats.juist++; }
    else if (s.online) { s.stats.fout++; if (k) s.stats.gefopt++; }
  }
  const gekozen = S.keuzes.map((k) => {
    const slachtoffers = Object.entries(S.stemmen).filter(([, i]) => i === k.i).map(([id]) => spelers.get(id)).filter(Boolean);
    if (!k.echt) for (const id of k.van) {
      const s = spelers.get(id);
      if (!s || !slachtoffers.length) continue;
      s.winst += 500 * slachtoffers.length; s.stats.gelogen += slachtoffers.length;
      s.geven = Math.min(2, slachtoffers.length);
    }
    return { tekst: k.tekst, juist: !!k.echt, van: k.van.map((id) => spelers.get(id)?.naam).filter(Boolean), namen: slachtoffers.map((s) => s.naam) };
  });
  for (const s of spelers.values()) s.punten += s.winst;
  naarFase('onthulling', null, { uitslag: { ...straffen(), gekozen } });
}

function awards() {
  const alle = [...spelers.values()];
  const top = (score, min = 1) => {
    const beste = Math.max(...alle.map(score));
    return beste >= min ? alle.filter((s) => score(s) === beste).map((s) => s.naam) : null;
  };
  return [
    ['Meesterleugenaar', 'heeft de meeste mensen bedrogen', top((s) => s.stats.gelogen)],
    ['Snelste getuige', 'antwoordde het snelst juist', top((s) => (s.stats.ms ? 1e6 / (s.stats.ms / s.stats.juist) : 0))],
    ['Goedgelovigste burger', 'trapte in de meeste leugens', top((s) => s.stats.gefopt)],
    ['Titelheld', 'schreef de vaakst gekozen titel', top((s) => s.stats.titels)],
    ['Hoofdverdachte', 'werd het vaakst aangewezen', top((s) => s.stats.gekozen)],
    ['Zondebok', 'kreeg de meeste slokken cadeau', top((s) => s.stats.gekregen)],
    ['Geheugenverlies', 'zat het vaakst fout', top((s) => s.stats.fout)],
  ].filter((a) => a[2]).slice(0, 6).map(([titel, waarom, namen]) => ({ titel, waarom, namen }));
}

// ---------- Wat elk scherm te zien krijgt ----------
const eigenBiecht = (s) => S.fase === 'stemmen' && S.biechten?.[S.bi].id === s.id;
const klaar = (s) => ({ vraag: S.antwoorden, volgorde: S.antwoorden, leugen: S.leugens, stemmen: S.stemmen })[S.fase]?.[s.id] !== undefined
  || eigenBiecht(s) || (S.fase === 'stemmen' && S.keuzes.every((k) => k.van.includes(s.id)));
const rest = () => (S.einde ? Math.max(0, S.einde - Date.now()) : null);

function tvBeeld() {
  const b = { fase: S.fase, titel: quiz.titel, adres, qr, waarschuwingen, rest: rest(), duur: S.duur, instellingen: quiz.instellingen,
    gaven: S.gaven || [], standRegel: S.standRegel,
    spelers: [...spelers.values()].map((s) => ({ id: s.id, naam: s.naam, kleur: s.kleur, punten: s.punten, winst: s.winst, online: s.online, klaar: S.fase !== 'lobby' && !(S.fase === 'stemmen' && S.biechten) && klaar(s) })) };
  // Bij de biecht enkel een teller: wie al "klaar" is, zou de schrijver verklappen.
  if (S.fase === 'stemmen' && S.biechten) b.teller = `${Object.keys(S.stemmen).length} gestemd`;
  if (['lobby', 'finale', 'aftermovie'].includes(S.fase)) return { ...b, awards: S.awards, films: S.films };
  const r = ronde(), v = vraag();
  Object.assign(b, { sleutel: `${S.r}-${S.v}-${S.bi || 0}`, ronde: { nr: S.r + 1, van: quiz.rondes.length, type: r.type, titel: r.titel, uitleg: r.uitleg, regel: quiz.instellingen.drinken ? r.regel : null } });
  if (['intro', 'stand'].includes(S.fase)) return b;
  b.vraag = { nr: S.v + 1, van: r.vragen.length, tekst: v.vraag, quote: v.quote, url: v.bestand && mediaUrl(v.bestand), video: !!v.bestand && VIDEO.test(v.bestand), stijl: v.stijl, focus: v.focus, stopOp: v.stopOp, eindeOp: v.eindeOp };
  if (S.biechten) b.vraag.quote = S.biechten[S.bi].tekst;
  if (S.fase === 'vraag') b.keuzes = S.keuzes;
  if (S.fase === 'volgorde') b.fotos = S.keuzes.map((f) => ({ url: mediaUrl(f.bestand) }));
  if (S.fase === 'uitslag' && r.type === 'volgorde') b.fotos = v.fotos.map((f) => ({ url: mediaUrl(f.bestand), wanneer: f.wanneer }));
  if (S.fase === 'stemmen') b.keuzes = S.keuzes.map((k) => k.tekst);
  if (S.fase === 'uitslag') Object.assign(b, { uitslag: S.uitslag, antwoord: S.uitslag.dader || v.antwoord, weetje: v.weetje });
  return b;
}
function spelerBeeld(s) {
  const b = { fase: S.fase, naam: s.naam, kleur: s.kleur, punten: s.punten, rest: rest(), klaar: S.fase !== 'lobby' && klaar(s), drinken: quiz.instellingen.drinken, soort: ronde()?.type };
  if (['uitslag', 'stand', 'finale'].includes(S.fase)) Object.assign(b, { straf: s.straf, geven: s.geven || 0, joker: s.joker,
    anderen: actief().filter((x) => x !== s).map((x) => ({ id: x.id, naam: x.naam })),
    gekregen: S.gaven.filter((g) => g.aanId === s.id).map((g) => ({ van: g.van, mee: g.mee })), gaf: S.gaven.filter((g) => g.vanId === s.id).map((g) => ({ aan: g.aan, mee: g.mee })) });
  if (S.fase === 'volgorde') Object.assign(b, { tekst: vraag().vraag || 'Van eerst naar laatst', aantal: S.keuzes.length, gekozen: S.antwoorden[s.id]?.keuze });
  if (S.fase === 'vraag') Object.assign(b, { tekst: vraag().vraag || 'Wie zei dit?', keuzes: S.keuzes.map((t, i) => ({ i, t })), gekozen: S.antwoorden[s.id]?.keuze });
  if (S.fase === 'leugen') Object.assign(b, { tekst: vraag().vraag, gekozen: S.leugens[s.id] });
  if (S.fase === 'stemmen') Object.assign(b, { eigenBiecht: eigenBiecht(s), tekst: S.biechten ? 'Wie schreef dit?' : vraag().vraag, keuzes: S.keuzes.map((k) => ({ i: k.i, t: k.tekst, eigen: k.van.includes(s.id) })), gekozen: S.keuzes[S.stemmen[s.id]]?.tekst });
  if (S.fase === 'uitslag') Object.assign(b, { winst: s.winst });
  // Tijdens de onthulling nog geen nieuwe punten tonen: dat zou de afloop verklappen.
  if (S.fase === 'onthulling') b.punten = s.punten - s.winst;
  if (['stand', 'finale', 'aftermovie'].includes(S.fase)) b.plaats = 1 + [...spelers.values()].filter((x) => x.punten > s.punten).length;
  return b;
}
function stuur() {
  io.to('tv').emit('beeld', tvBeeld());
  for (const s of spelers.values()) if (s.socket) io.to(s.socket).emit('beeld', spelerBeeld(s));
}
function iedereenKlaar() {
  const a = actief();
  if (['vraag', 'volgorde', 'leugen', 'stemmen'].includes(S.fase) && a.length && a.every(klaar)) {
    clearTimeout(klok);
    const fase = S.fase, start = S.start;
    klok = setTimeout(() => { if (S.fase === fase && S.start === start) verder(); }, 900);
  }
}

// ---------- Verbindingen ----------
io.on('connection', (sock) => {
  let ik = null;

  sock.on('tv', () => {
    if (!isLaptop(sock.handshake.address)) return;
    sock.join('tv');
    if (sock.data.tv) return;
    sock.data.tv = true;
    if (S.fase === 'lobby') laadQuiz();
    sock.emit('beeld', tvBeeld());
    sock.on('verder', (fase) => { if (fase === S.fase) verder(); }); // dubbel tikken slaat niets over
    sock.on('opnieuw', () => {
      clearTimeout(klok);
      laadQuiz();
      S = { fase: 'lobby', r: 0, v: 0 };
      for (const [id, s] of spelers) { if (!s.online) spelers.delete(id); else Object.assign(s, { punten: 0, winst: 0, straf: false, geven: 0, joker: true, stats: leeg() }); }
      stuur();
    });
    sock.on('verwijder', (id) => {
      const s = spelers.get(id);
      if (!s) return;
      if (s.socket) io.to(s.socket).emit('eruit');
      spelers.delete(id);
      stuur(); iedereenKlaar();
    });
  });

  sock.on('meedoen', ({ id, naam } = {}, antwoord) => {
    if (typeof antwoord !== 'function' || typeof id !== 'string' || id.length > 60) return;
    let s = spelers.get(id);
    if (!s) {
      naam = String(naam || '').trim().slice(0, 14);
      if (!naam) return antwoord({ fout: '' });
      const zelfde = [...spelers.values()].find((x) => norm(x.naam) === norm(naam));
      if (zelfde?.online) return antwoord({ fout: 'Die naam is al bezet. Kies een andere.' });
      if (zelfde) { spelers.delete(zelfde.id); s = zelfde; verhuis(zelfde.id, id); s.id = id; }
      else {
        const vrij = KLEUREN.find((k) => ![...spelers.values()].some((x) => x.kleur === k)) || kies(KLEUREN);
        s = { id, naam, kleur: vrij, punten: 0, winst: 0, straf: false, geven: 0, joker: true, stats: leeg() };
      }
      spelers.set(id, s);
    }
    s.online = true; s.socket = sock.id; ik = s;
    antwoord({ ok: true });
    stuur();
  });

  const doe = (fase, actie) => (waarde, antwoord) => {
    const zeg = typeof antwoord === 'function' ? antwoord : () => {};
    if (!ik || spelers.get(ik.id) !== ik || S.fase !== fase || klaar(ik)) return zeg({});
    const fout = actie(waarde);
    if (fout) return zeg({ fout });
    zeg({ ok: true });
    stuur(); iedereenKlaar();
  };
  sock.on('antwoord', doe('vraag', (i) => {
    if (!Number.isInteger(i) || !S.keuzes[i]) return 'Kies een antwoord.';
    S.antwoorden[ik.id] = { keuze: S.keuzes[i], ms: Date.now() - S.start };
  }));
  sock.on('volgorde', doe('volgorde', (rij) => {
    const n = S.keuzes.length;
    if (!Array.isArray(rij) || rij.length !== n || new Set(rij).size !== n || !rij.every((x) => Number.isInteger(x) && x >= 0 && x < n)) return 'Zet eerst alle foto\'s in een volgorde.';
    S.antwoorden[ik.id] = { keuze: rij, ms: Date.now() - S.start };
  }));
  // Een slok uitdelen, of met de joker iemand laten meedrinken met jouw straf.
  sock.on('geef', ({ aan, mee } = {}) => {
    const doel = spelers.get(aan);
    if (!ik || spelers.get(ik.id) !== ik || !doel || doel === ik || !quiz.instellingen.drinken || !['uitslag', 'stand', 'finale'].includes(S.fase)) return;
    if (mee) { if (!ik.joker || !ik.straf) return; ik.joker = false; }
    else { if (!(ik.geven > 0)) return; ik.geven--; }
    doel.stats.gekregen++;
    S.gaven.push({ van: ik.naam, vanId: ik.id, aan: doel.naam, aanId: doel.id, mee: !!mee });
    stuur();
  });
  sock.on('leugen', doe('leugen', (t) => {
    t = String(t || '').trim().slice(0, 90);
    if (!t) return 'Schrijf eerst een afloop.';
    if (ronde().type === 'video' && norm(t) === norm(vraag().antwoord)) return 'Dit is de echte afloop! Verzin iets anders.';
    if (ronde().type === 'video' && (vraag().verboden || []).some((w) => norm(t).includes(norm(w)))) return 'Je zit te dicht bij de waarheid. Verzin iets anders, en onthoud dit voor de stemming.';
    S.leugens[ik.id] = t;
  }));
  sock.on('stem', doe('stemmen', (i) => {
    if (!Number.isInteger(i) || !S.keuzes[i]) return 'Kies een afloop.';
    if (S.keuzes[i].van.includes(ik.id)) return 'Dit is je eigen leugen.';
    S.stemmen[ik.id] = i;
  }));

  sock.on('disconnect', () => {
    if (!ik || ik.socket !== sock.id) return;
    ik.online = false; ik.socket = null;
    stuur(); iedereenKlaar();
  });
});
function leeg() { return { juist: 0, fout: 0, ms: 0, gelogen: 0, gefopt: 0, titels: 0, gekozen: 0, gekregen: 0 }; }
function verhuis(oud, nieuw) {
  for (const o of [S.antwoorden, S.leugens, S.stemmen]) if (o && oud in o) { o[nieuw] = o[oud]; delete o[oud]; }
  if (Array.isArray(S.keuzes)) for (const k of S.keuzes) { if (k.van) k.van = k.van.map((x) => (x === oud ? nieuw : x)); if (k.speler === oud) k.speler = nieuw; }
  for (const x of S.biechten || []) if (x.id === oud) x.id = nieuw;
  for (const g of S.gaven || []) { if (g.vanId === oud) g.vanId = nieuw; if (g.aanId === oud) g.aanId = nieuw; }
}

// ---------- Start ----------
laadQuiz();
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Poort ${POORT} is bezet. Probeer een andere, bv. PORT=3001 npm start` : e.message);
  process.exit(1);
});
server.listen(POORT, '0.0.0.0', async () => {
  adres = `http://${lokaalAdres()}:${POORT}`;
  qr = await QRCode.toString(adres, { type: 'svg', margin: 1, color: { dark: '#17211d', light: '#ffffff' } });
  console.log(`\n  Op de tv:   http://localhost:${POORT}/tv\n  Op je gsm:  ${adres}\n`);
  waarschuwingen.forEach((w) => console.log('  Let op: ' + w));
});
