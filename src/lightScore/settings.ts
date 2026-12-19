import {staffColor} from '../staffDisplay';
import type {LightLineTransition,ViewSettings} from '../types';

export function lightStaffColor(staff:number,count:number,settings:ViewSettings) {
  const saved=settings.lightStaffColors?.[staff];
  if(saved&&/^#[0-9a-f]{6}$/i.test(saved))return saved;
  if(staff===1)return '#9f60ff';
  if(staff===2)return '#ff92d5';
  return staffColor(staff,count,settings);
}

/** Percent; old projects retain the currently approved motion at 100%. */
export function normalizeLongBounceSpeed(value:unknown){
  return typeof value==='number'&&Number.isFinite(value)?Math.max(50,Math.min(200,value)):100;
}

export function normalizeLineTransition(value:unknown):LightLineTransition{return value==='portal-transfer'||value==='fade-transfer'?'portal-transfer':'gentle-flight';}
export function normalizeLineMotion(value:unknown){return typeof value==='number'&&Number.isFinite(value)?Math.max(20,Math.min(100,value)):40;}
export function lightMotionParameters(value:number){
  const strength=Number.isFinite(value)?Math.max(0,Math.min(1,value)):.55;
  return {height:strength*1.25,response:.35+strength*.85};
}
