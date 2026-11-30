import { BALL_RADIUS, PLAYFIELD_CX, TABLE_HEIGHT, TABLE_WIDTH } from './physics.js';

const LOGO_CENTER_X = PLAYFIELD_CX;
const LOGO_CENTER_Y = 438;
const LOGO_DRAW_RADIUS = 80;
const LOGO_CLIP_RADIUS = LOGO_DRAW_RADIUS * 0.965;

/**
 * Custom HTML5 Canvas renderer layered over Matter.js physics coordinates.
 */
export class PinballRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = TABLE_WIDTH * this.dpr;
    this.canvas.height = TABLE_HEIGHT * this.dpr;

    this.logoImg = null;
    this.logoReady = false;
    this.particles = [];
    this.floatingTexts = [];
    this.ballTrail = [];
    this.comboGlow = 0;

    this.#loadLogo();
  }

  #loadLogo() {
    const img = new Image();
    let triedJpg = false;
    img.onload = () => {
      this.logoImg = img;
      this.logoReady = true;
    };
    img.onerror = () => {
      if (!triedJpg) {
        triedJpg = true;
        img.src = 'assets/logo-hmsi.jpg';
      }
    };
    img.src = 'assets/logo-hmsi.png';
  }

  triggerComboGlow(amount = 1) {
    this.comboGlow = Math.max(this.comboGlow, Math.min(1, amount));
  }

  spawnParticles(x, y, count = 12, accentColor = '#FFE066') {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = 1.6 + Math.random() * 3.6;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 1.8 + Math.random() * 2.2,
        life: 1,
        decay: 2.1 + Math.random() * 1.1,
        color: i % 3 === 0 ? '#FFFFFF' : accentColor
      });
    }
  }

  spawnFloatingText(x, y, text, color = '#FFE066') {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 1,
      vy: -44
    });
  }

  clearEffects() {
    this.particles.length = 0;
    this.floatingTexts.length = 0;
    this.ballTrail.length = 0;
    this.comboGlow = 0;
  }

  updateEffects(dtSec, ball) {
    if (this.comboGlow > 0) {
      this.comboGlow = Math.max(0, this.comboGlow - dtSec * 1.35);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.06;
      p.life -= p.decay * dtSec;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y += ft.vy * dtSec;
      ft.life -= dtSec * 1.15;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }

    if (ball) {
      const speed = Math.hypot(ball.velocity.x, ball.velocity.y);
      if (speed > 4.8) {
        this.ballTrail.push({ x: ball.position.x, y: ball.position.y });
        if (this.ballTrail.length > 10) {
          this.ballTrail.shift();
        }
      } else if (this.ballTrail.length > 0) {
        this.ballTrail.shift();
      }
    }
  }

  render(physics, multiplier = 1) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    this.#drawPlayfieldBackground(ctx);
    this.#drawCenterLogoDecal(ctx);
    this.#drawRollovers(ctx, physics.rollovers, multiplier);
    this.#drawTableWalls(ctx, physics);
    this.#drawSlingshots(ctx, physics.slingshots);
    this.#drawBumpers(ctx, physics.bumpers);
    this.#drawPlunger(ctx, physics);
    this.#drawFlippers(ctx, physics.flippers);
    this.#drawBallTrail(ctx);
    if (physics.ball) {
      this.#drawBall(ctx, physics.ball);
    }
    this.#drawParticles(ctx);
    this.#drawFloatingTexts(ctx);

    ctx.restore();
  }

  #drawPlayfieldBackground(ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, TABLE_HEIGHT);
    grad.addColorStop(0, '#05162B');
    grad.addColorStop(0.5, '#08203E');
    grad.addColorStop(1, '#05162B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);

    // Subtle concentric orbital lines echoing the HMSI globe motif
    ctx.save();
    ctx.strokeStyle = 'rgba(247, 185, 23, 0.08)';
    ctx.lineWidth = 1;
    [118, 165, 224].forEach((radius) => {
      ctx.beginPath();
      ctx.arc(LOGO_CENTER_X, LOGO_CENTER_Y, radius, 0, Math.PI * 2);
      ctx.stroke();
    });

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.05)';
    ctx.beginPath();
    ctx.ellipse(LOGO_CENTER_X, LOGO_CENTER_Y, 178, 66, -0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(LOGO_CENTER_X, LOGO_CENTER_Y, 178, 66, 0.35, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle drain guide chevron
    ctx.fillStyle = 'rgba(247, 185, 23, 0.14)';
    ctx.font = '600 11px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DRAIN', PLAYFIELD_CX, 774);
    ctx.restore();
  }

  #drawCenterLogoDecal(ctx) {
    const cx = LOGO_CENTER_X;
    const cy = LOGO_CENTER_Y;
    const r = LOGO_DRAW_RADIUS;
    const clipR = LOGO_CLIP_RADIUS;

    if (this.logoReady && this.logoImg) {
      ctx.save();
      ctx.globalAlpha = 0.4 + this.comboGlow * 0.18;
      ctx.beginPath();
      ctx.arc(cx, cy, clipR, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(this.logoImg, cx - r, cy - r, r * 2, r * 2);
      ctx.restore();
    }

    // Crisp golden outer ring outside clip region
    ctx.save();
    if (this.comboGlow > 0.02) {
      ctx.shadowColor = '#FFE066';
      ctx.shadowBlur = 16 * this.comboGlow;
    }
    ctx.strokeStyle = this.comboGlow > 0.25 ? '#FFE066' : 'rgba(247, 185, 23, 0.72)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, clipR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  #drawRollovers(ctx, rollovers, multiplier) {
    rollovers.forEach((lane, index) => {
      ctx.save();
      if (lane.lit) {
        ctx.shadowColor = '#FFE066';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#F7B917';
        ctx.strokeStyle = '#FFE066';
      } else {
        ctx.fillStyle = '#0A2A4F';
        ctx.strokeStyle = 'rgba(247, 185, 23, 0.45)';
      }

      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(lane.x - 11, lane.y - 16, 22, 32, 11);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = lane.lit ? '#05162B' : '#E2E8F0';
      ctx.font = '700 11px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(index + 1), lane.x, lane.y + 0.5);
      ctx.restore();
    });

    // Multiplier indicator below rollover lanes
    ctx.save();
    ctx.fillStyle = multiplier > 1 ? '#FFE066' : '#B8C7D9';
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`BONUS x${multiplier}`, PLAYFIELD_CX, 160);
    ctx.restore();
  }

  #drawTableWalls(ctx, physics) {
    ctx.save();

    // Smooth top arch rim (radius 228 center, 24 thickness -> inner 216, outer 240)
    ctx.strokeStyle = '#0A2A4F';
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.arc(240, 228, 228, Math.PI, 0, false);
    ctx.stroke();

    // Golden inner rail of arch
    ctx.strokeStyle = '#F7B917';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(240, 228, 216, Math.PI, 0, false);
    ctx.stroke();

    // Left outer wall (x=0..24, y=228..626)
    ctx.fillStyle = '#0A2A4F';
    ctx.fillRect(0, 228, 24, 398);
    ctx.strokeStyle = '#F7B917';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(24, 228);
    ctx.lineTo(24, 626);
    ctx.stroke();

    // Right outer wall (x=456..480, y=228..788)
    ctx.fillStyle = '#0A2A4F';
    ctx.fillRect(456, 228, 24, 572);
    ctx.beginPath();
    ctx.moveTo(456, 228);
    ctx.lineTo(456, 788);
    ctx.stroke();

    // Plunger divider wall & rounded cap
    ctx.fillStyle = '#0A2A4F';
    ctx.strokeStyle = '#F7B917';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(412, 198, 12, 602, 6);
    ctx.fill();
    ctx.stroke();

    // One-way gate wire
    ctx.save();
    ctx.strokeStyle = physics.oneWayGate.isSensor ? 'rgba(247, 185, 23, 0.45)' : '#FFE066';
    ctx.lineWidth = 3;
    if (physics.oneWayGate.isSensor) {
      ctx.setLineDash([5, 4]);
    }
    ctx.beginPath();
    ctx.moveTo(418, 204);
    ctx.lineTo(452, 182);
    ctx.stroke();
    ctx.restore();

    // Sloped lower aprons (draw direct from Matter bodies)
    const apronBodies = physics.staticBodies.filter(
      (b) => b.label === 'apron-left' || b.label === 'apron-right'
    );
    apronBodies.forEach((body) => {
      this.#drawBodyPolygon(ctx, body, '#0A2A4F', '#F7B917', 2);
    });

    // Side deflectors
    physics.deflectors.forEach((body) => {
      this.#drawBodyPolygon(ctx, body, '#0A2A4F', '#F7B917', 2);
    });

    // Rollover lane divider posts
    [138, 191, 245, 298].forEach((dx) => {
      ctx.fillStyle = '#0A2A4F';
      ctx.strokeStyle = '#F7B917';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(dx - 5, 93, 10, 50, 5);
      ctx.fill();
      ctx.stroke();
    });

    ctx.restore();
  }

  #drawBodyPolygon(ctx, body, fillStyle, strokeStyle, lineWidth = 2) {
    const verts = body.vertices;
    if (!verts || verts.length < 3) {
      return;
    }
    ctx.save();
    ctx.fillStyle = fillStyle;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(verts[0].x, verts[0].y);
    for (let i = 1; i < verts.length; i++) {
      ctx.lineTo(verts[i].x, verts[i].y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  #drawSlingshots(ctx, slingshots) {
    slingshots.forEach((sling) => {
      const verts = sling.body.vertices;
      const active = sling.pulse > 0.05;
      ctx.save();
      if (active) {
        ctx.shadowColor = '#FFE066';
        ctx.shadowBlur = 14 * sling.pulse;
      }
      ctx.fillStyle = active ? '#133C6D' : '#0A2A4F';
      ctx.strokeStyle = active ? '#FFE066' : '#F7B917';
      ctx.lineWidth = active ? 3 : 2;

      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < verts.length; i++) {
        ctx.lineTo(verts[i].x, verts[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });
  }

  #drawBumpers(ctx, bumpers) {
    bumpers.forEach((bumper) => {
      const scale = 1 + bumper.pulse * 0.16;
      const active = bumper.pulse > 0.05;
      ctx.save();
      ctx.translate(bumper.x, bumper.y);
      ctx.scale(scale, scale);

      if (active) {
        ctx.shadowColor = '#FFE066';
        ctx.shadowBlur = 18 * bumper.pulse;
      }

      // 8-tooth gear outer silhouette echoing the HMSI logo
      const teeth = 8;
      const outerR = bumper.r + 3;
      const innerR = bumper.r - 1.5;
      ctx.fillStyle = active ? '#FFE066' : '#F7B917';
      ctx.beginPath();
      for (let i = 0; i < teeth * 2; i++) {
        const angle = (i * Math.PI) / teeth;
        const rad = i % 2 === 0 ? outerR : innerR;
        const px = Math.cos(angle) * rad;
        const py = Math.sin(angle) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      // Inner deep navy cap
      ctx.fillStyle = '#0A2A4F';
      ctx.beginPath();
      ctx.arc(0, 0, bumper.r - 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = active ? '#FFFFFF' : '#FFE066';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 10px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+100', 0, 0.5);

      ctx.restore();
    });
  }

  #drawPlunger(ctx, physics) {
    const charge = physics.plungerCharge;
    const compressOffset = charge * 22;
    const headTopY = 746 + compressOffset;

    ctx.save();
    // Spring coils
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    const springTop = headTopY + 10;
    const springBottom = 788;
    const coils = 5;
    ctx.beginPath();
    ctx.moveTo(440, springTop);
    for (let i = 1; i <= coils; i++) {
      const y = springTop + ((springBottom - springTop) * i) / (coils + 1);
      const x = i % 2 === 0 ? 433 : 447;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(440, springBottom);
    ctx.stroke();

    // Plunger cap
    ctx.fillStyle = charge > 0.15 ? '#FFE066' : '#F7B917';
    ctx.strokeStyle = '#05162B';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(426, headTopY, 28, 12, 3);
    ctx.fill();
    ctx.stroke();

    // Vertical power meter bar along right edge of shooter lane
    const meterX = 450;
    const meterY = 650;
    const meterH = 88;
    ctx.fillStyle = 'rgba(10, 42, 79, 0.85)';
    ctx.fillRect(meterX, meterY, 4, meterH);
    if (charge > 0.01) {
      const fillH = meterH * charge;
      ctx.fillStyle = charge > 0.78 ? '#FFE066' : '#F7B917';
      ctx.fillRect(meterX, meterY + (meterH - fillH), 4, fillH);
    }
    ctx.restore();
  }

  #drawFlippers(ctx, flippers) {
    flippers.forEach((flipper) => {
      ctx.save();
      ctx.translate(flipper.pivotX, flipper.pivotY);
      ctx.rotate(flipper.angle);

      const xStart = flipper.side === 'left' ? -8 : -70;
      ctx.fillStyle = '#0A2A4F';
      ctx.strokeStyle = flipper.pressed ? '#FFE066' : '#F7B917';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(xStart, -8, 78, 16, 8);
      ctx.fill();
      ctx.stroke();

      // Pivot rivet
      ctx.fillStyle = '#F7B917';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    });
  }

  #drawBallTrail(ctx) {
    const len = this.ballTrail.length;
    for (let i = 0; i < len; i++) {
      const point = this.ballTrail[i];
      const ratio = (i + 1) / len;
      ctx.save();
      ctx.globalAlpha = ratio * 0.24;
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.arc(point.x, point.y, BALL_RADIUS * (0.45 + ratio * 0.45), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  #drawBall(ctx, ball) {
    const { x, y } = ball.position;
    ctx.save();
    const grad = ctx.createRadialGradient(x - 3.5, y - 3.5, 1.5, x, y, BALL_RADIUS);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.55, '#E2E8F0');
    grad.addColorStop(1, '#64748B');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  #drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  #drawFloatingTexts(ctx) {
    for (const ft of this.floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, ft.life);
      ctx.fillStyle = ft.color;
      ctx.font = '700 14px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#05162B';
      ctx.lineWidth = 3;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }
}
