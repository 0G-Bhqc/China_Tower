import * as THREE from 'three';
import { hashNoise } from './noise';

export function createMedallionTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#847c6a';
    ctx.fillRect(0, 0, 512, 512);
    ctx.translate(256, 256);
    for (let petal = 0; petal < 8; petal += 1) {
      ctx.save();
      ctx.rotate((petal / 8) * Math.PI * 2);
      ctx.strokeStyle = 'rgba(240,234,218,0.85)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.ellipse(0, -118, 44, 96, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(60,52,42,0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, -118, 30, 78, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(240,234,218,0.9)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(60,52,42,0.75)';
    ctx.beginPath();
    ctx.arc(0, 0, 30, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createFoamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 16);
    for (let i = 0; i < 220; i += 1) {
      const x = hashNoise(i, 77) * 256;
      const w = 2 + hashNoise(i, 78) * 7;
      ctx.fillStyle = `rgba(235,242,238,${0.25 + hashNoise(i, 79) * 0.5})`;
      ctx.fillRect(x, 4 + hashNoise(i, 80) * 8, w, 1.5 + hashNoise(i, 81) * 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(24, 1);
  return tex;
}

export function createBalustradePanelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d6d0bf';
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = 'rgba(90,80,64,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, 248, 56);
    for (let v = 0; v < 4; v += 1) {
      const cx = 32 + v * 64;
      ctx.beginPath();
      ctx.ellipse(cx, 32, 14, 20, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, 32, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 22, 32);
      ctx.lineTo(cx - 12, 32);
      ctx.moveTo(cx + 12, 32);
      ctx.lineTo(cx + 22, 32);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

export function createWaterlineGradientTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, '#7b7566');
    grad.addColorStop(0.62, '#6e685c');
    grad.addColorStop(0.85, '#54503f');
    grad.addColorStop(1, '#424b38');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 2, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
