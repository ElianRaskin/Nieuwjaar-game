// Vuurwerk en confetti. Staat stil als er niets te vieren is.
const feest = (() => {
  const c = document.querySelector('#vuurwerk'), g = c.getContext('2d');
  const KLEUR = ['#f4c556', '#fff3cf', '#f2594b', '#45a5f5', '#f07bb4', '#3cc48d'];
  const stil = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const een = (a) => a[Math.floor(Math.random() * a.length)];
  let deeltjes = [], aan = false, bezig = false, vorige = 0, wacht = 0;
  const maat = () => { c.width = innerWidth; c.height = innerHeight; };
  addEventListener('resize', maat); maat();
  function knal() {
    const x = c.width * (.08 + Math.random() * .84), y = c.height * (.08 + Math.random() * .4), k = een(KLEUR), kracht = c.height * (.4 + Math.random() * .35);
    for (let i = 0; i < 84; i++) { const h = i / 84 * 6.283, v = kracht * (i % 3 ? 1 : .55); deeltjes.push({ x, y, vx: Math.cos(h) * v, vy: Math.sin(h) * v, k: i % 3 ? k : '#fff3cf', t: 0, duur: 1.5 + Math.random() * .6 }); }
  }
  function beeld(nu) {
    const dt = Math.min(.05, (nu - vorige) / 1000); vorige = nu;
    g.clearRect(0, 0, c.width, c.height);
    if (aan && (wacht -= dt) < 0) { knal(); wacht = .35 + Math.random() * .8; }
    deeltjes = deeltjes.filter((d) => (d.t += dt) < d.duur && d.y < c.height + 20);
    for (const d of deeltjes) {
      const rem = Math.exp(-dt * (d.papier ? .8 : 1.7)); d.vx *= rem; d.vy = d.vy * rem + c.height * (d.papier ? .5 : .09) * dt; d.x += d.vx * dt; d.y += d.vy * dt;
      g.globalAlpha = Math.min(1, (d.duur - d.t) * 1.4); g.fillStyle = d.k;
      const m = c.height / 720;
      if (d.papier) { g.save(); g.translate(d.x, d.y); g.rotate(d.t * d.draai); g.fillRect(-5 * m, -3 * m, 10 * m, 6 * m * Math.cos(d.t * 7)); g.restore(); }
      else { g.strokeStyle = d.k; g.lineWidth = 3.6 * m; g.lineCap = 'round'; g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x - d.vx * .06, d.y - d.vy * .06); g.stroke(); }
    }
    g.globalAlpha = 1;
    if (aan || deeltjes.length) requestAnimationFrame(beeld); else bezig = false;
  }
  const start = () => { if (!bezig) { bezig = true; vorige = performance.now(); requestAnimationFrame(beeld); } };
  return {
    vuurwerk(x) { if (stil) return; aan = x; if (x) start(); },
    confetti(n) { if (stil) return; for (let i = 0; i < n; i++) deeltjes.push({ papier: true, x: c.width * Math.random(), y: -20 - Math.random() * c.height * .3, vx: (Math.random() - .5) * 120, vy: c.height * .15, k: een(KLEUR), draai: (Math.random() - .5) * 9, t: 0, duur: 4 }); start(); },
  };
})();
