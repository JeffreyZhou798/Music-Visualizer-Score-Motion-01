import {describe, expect, it} from 'vitest';
import {hexToHsv, hsvToHex, reelPositions, stepValue} from './controlValues';

describe('voice color editing preserves saved colors', () => {
  it('round trips saturated, neutral and very dark RGB values without quantization loss', () => {
    for (const r of [0,1,17,127,254,255]) for (const g of [0,1,63,128,255]) for (const b of [0,1,32,192,255]) {
      const hex = '#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join('');
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    }
  });
  it('keeps the chosen hue at white/black so restoring saturation retains the hue', () => {
    expect(hexToHsv('#000000',270)).toEqual({h:270,s:0,v:0});
    expect(hexToHsv('#ffffff',270)).toEqual({h:270,s:0,v:1});
    expect(hsvToHex({h:270,s:1,v:1})).toBe('#8000ff');
    expect(hsvToHex({h:360,s:1,v:1})).toBe('#ff0000');
  });
});

describe('fine parameter adjustment', () => {
  it('can reach both endpoints and return to the original fractional value', () => {
    let value = .65;
    for(let i=0;i<100;i++) value=stepValue(value,1,0,1,.01);
    expect(value).toBe(1);
    for(let i=0;i<100;i++) value=stepValue(value,-1,0,1,.01);
    expect(value).toBe(0);
    for(let i=0;i<65;i++) value=stepValue(value,1,0,1,.01);
    expect(value).toBe(.65);
  });
  it('supports signed milliseconds and five-point percentage steps', () => {
    expect(stepValue(-10,1,-500,500,10)).toBe(0);
    expect(stepValue(-500,-1,-500,500,10)).toBe(-500);
    expect(stepValue(195,1,50,200,5)).toBe(200);
  });
});

describe('odometer carries and interrupted rolls', () => {
  it('rolls 9→0 forward and 0→9 backward by one cell', () => {
    const up=reelPositions(19,0,true),down=reelPositions(10,9,false);
    expect(up.to-up.from).toBe(1);
    expect(down.to-down.from).toBe(-1);
  });
  it('can change direction mid-roll while ending on the requested digit', () => {
    for(const position of [9.2,10,14.7,19.8,20.3]) for(const digit of [0,2,9]) for(const rising of [true,false]) {
      const {from,to}=reelPositions(position,digit,rising);
      expect(to%10).toBe(digit);
      expect(to).toBeGreaterThanOrEqual(0);
      expect(to).toBeLessThan(30);
      expect(rising ? to>=from-.001 : to<=from+.001).toBe(true);
    }
  });
});
