import assert from 'node:assert/strict'
import { moduleURL } from './load-game-module.mjs'
class Node {
  constructor() { this.gain={value:1}; this.frequency={value:0}; this.playbackRate={value:1}; this.threshold={};this.knee={};this.ratio={};this.attack={};this.release={}; this.connections=[] }
  connect(node) { this.connections.push(node) }
  disconnect() { this.connections=[]; this.disconnected=true }
  start() { this.started=true; Context.latest.started.push(this) }
  stop() { this.stopped=true; queueMicrotask(()=>this.onended?.()) }
  setPosition(x,y,z) { this.position=[x,y,z] }
}
class Context {
  static latest
  constructor() { Context.latest=this;this.state='suspended';this.sampleRate=1000;this.destination=new Node();this.started=[];this.panners=[];this.listener=Object.fromEntries(['positionX','positionY','positionZ','forwardX','forwardY','forwardZ','upX','upY','upZ'].map(k=>[k,{value:0}])) }
  async resume() { this.state='running' }
  async close() { this.state='closed' }
  createGain() { return new Node() } createDynamicsCompressor() { return new Node() } createBiquadFilter() { return new Node() }
  createPanner() { const node=new Node();this.panners.push(node);return node }
  createBufferSource() { return new Node() }
  createBuffer(channels,length,sampleRate) { const data=Array.from({length:channels},()=>new Float32Array(length));return {length,sampleRate,numberOfChannels:channels,getChannelData:i=>data[i],copyToChannel:(d,i)=>data[i].set(d)} }
  async decodeAudioData() { const b=this.createBuffer(1,100,1000);b.getChannelData(0).fill(.1,20,60);return b }
}
globalThis.AudioContext=Context
globalThis.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(10)})
const {CombatAudio}=await import(moduleURL('audio'))
const audio=new CombatAudio();await audio.unlock();const c=Context.latest
assert.equal(c.started.length,0,'unlock preloads without playing')
audio.play('shot');const shot=c.started.at(-1)
assert.ok(shot.buffer.length<100,'recorded leading silence is trimmed')
audio.play('enemy',{x:2,y:1,z:-4},6)
assert.equal(c.started.at(-1).buffer,shot.buffer,'near enemy uses close rifle recording')
assert.deepEqual(c.panners.at(-1).position,[2,1,-4]);assert.equal(c.panners.at(-1).panningModel,'HRTF')
audio.play('enemy',{x:20,y:1,z:0},20)
assert.notEqual(c.started.at(-1).buffer,shot.buffer,'distant enemy uses distant report')
audio.listener({x:1,y:2,z:3},{x:0,y:0,z:-1});assert.equal(c.listener.positionX.value,1);assert.equal(c.listener.forwardZ.value,-1)
audio.muted=true;assert.ok(c.started.every(n=>n.stopped),'mute stops current voices')
const count=c.started.length;audio.play('shot');assert.equal(c.started.length,count)
audio.muted=false;audio.play('step');audio.play('bolt');audio.dispose();await Promise.resolve()
assert.equal(c.state,'closed');assert.ok(c.started.every(n=>n.disconnected),'dispose disconnects voices')
// Unsupported codecs/network failures still produce a cached sound, not a rejected start.
globalThis.fetch=async()=>{throw new Error('offline')}
const fallback=new CombatAudio();await fallback.unlock();fallback.play('shot');assert.ok(Context.latest.started.at(-1).buffer.length>0);fallback.dispose()
console.log('PASS: audio preload/fallback, trimmed attack, near/far spatial routing, mute and cleanup.')
