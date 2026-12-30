export type CombatSound = 'shot' | 'enemy' | 'step' | 'reload' | 'reloadEnd' | 'bolt' | 'hit' | 'empty' | 'win'
type Position = { x: number; y: number; z: number }

// Local CC0 recordings, with short mechanical/footstep layers generated once.
export class CombatAudio {
  private context?: AudioContext
  private master?: GainNode
  private limiter?: DynamicsCompressorNode
  private samples = new Map<string, AudioBuffer>()
  private voices = new Set<AudioBufferSourceNode>()
  private loading?: Promise<void>
  private disposed = false
  private silent = false
  get muted() { return this.silent }
  set muted(value: boolean) { this.silent = value; if (value) this.stop() }
  async unlock() {
    if (this.disposed) return
    this.context ??= new AudioContext()
    const c = this.context
    if (!this.master) {
      this.master = c.createGain(); this.master.gain.value = .8
      this.limiter = c.createDynamicsCompressor()
      this.limiter.threshold.value = -9; this.limiter.knee.value = 6; this.limiter.ratio.value = 8
      this.limiter.attack.value = .002; this.limiter.release.value = .12
      this.master.connect(this.limiter); this.limiter.connect(c.destination)
      for (const kind of ['step', 'bolt', 'hit', 'empty', 'shot', 'enemy', 'reload', 'reloadEnd', 'win'] as CombatSound[]) this.samples.set(kind, this.synthesize(kind))
    }
    await c.resume()
    this.loading ??= this.loadSamples()
    await this.loading
  }
  private async loadSamples() {
    const context = this.context!
    await Promise.all(['shot', 'enemy', 'reload', 'reloadEnd', 'empty'].map(async kind => {
      try {
        const response = await fetch(`/vendor/tactical/audio/${kind}.ogg`)
        if (!response.ok) return
        const decoded = await context.decodeAudioData(await response.arrayBuffer())
        // Remove leading digital silence: the transient must start with the muzzle flash.
        let start = decoded.length, end = 0
        for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
          const data = decoded.getChannelData(ch)
          for (let i = 0; i < data.length; i++) if (Math.abs(data[i]!) > .002) { start = Math.min(start, i); break }
          for (let i = data.length - 1; i >= 0; i--) if (Math.abs(data[i]!) > .001) { end = Math.max(end, i + 1); break }
        }
        if (end <= start) return
        start = Math.max(0, start - Math.round(context.sampleRate * .002)); end = Math.min(decoded.length, end + Math.round(context.sampleRate * .035))
        const buffer = context.createBuffer(decoded.numberOfChannels, end - start, decoded.sampleRate)
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) buffer.copyToChannel(decoded.getChannelData(ch).subarray(start, end), ch)
        if (!this.disposed) this.samples.set(kind, buffer)
      } catch { /* Cached fallback keeps unsupported codecs/offline loads playable. */ }
    }))
  }
  private synthesize(kind: CombatSound) {
    const c = this.context!, shot = kind === 'shot' || kind === 'enemy'
    const duration = shot ? .3 : kind === 'step' ? .14 : kind === 'win' ? .45 : kind === 'bolt' ? .22 : .08
    const buffer = c.createBuffer(1, Math.ceil(c.sampleRate * duration), c.sampleRate), data = buffer.getChannelData(0)
    let low = 0
    for (let i = 0; i < data.length; i++) {
      const t = i / c.sampleRate, noise = Math.random() * 2 - 1
      low += (noise - low) * (kind === 'step' ? .035 : .2)
      const attack = Math.min(1, t / .0015)
      if (shot) data[i] = attack * (noise * Math.exp(-t * 150) * .8 + low * Math.exp(-t * 24) * .8 + Math.sin(t * 550 * Math.exp(-t * 4)) * Math.exp(-t * 40) * .35)
      else if (kind === 'step') data[i] = attack * (low * Math.exp(-t * 30) * 1.1 + noise * Math.exp(-t * 75) * .06)
      else if (kind === 'win') data[i] = Math.sin(2 * Math.PI * (t < .18 ? 523 : 784) * t) * Math.sin(Math.PI * t / duration) * .1
      else {
        const second = Math.max(0, t - .09)
        const envelope = Math.exp(-t * 100) + (kind === 'bolt' && t > .09 ? Math.exp(-second * 65) * .7 : 0)
        data[i] = attack * (noise * .4 + Math.sin(t * 2 * Math.PI * 1800) * .08) * envelope
      }
    }
    return buffer
  }
  listener(position: Position, forward: Position) {
    const l = this.context?.listener
    if (!l) return
    if (l.positionX) {
      l.positionX.value = position.x; l.positionY.value = position.y; l.positionZ.value = position.z
      l.forwardX.value = forward.x; l.forwardY.value = forward.y; l.forwardZ.value = forward.z
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0
    } else { l.setPosition(position.x, position.y, position.z); l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0) }
  }
  play(kind: CombatSound, position?: Position, distance = 0, quiet = false) {
    const c = this.context, master = this.master
    if (!c || !master || this.silent || this.disposed || c.state !== 'running') return
    // Nearby enemies share the rifle's close report. Distant shots use its tail recording.
    const sample = this.samples.get(kind === 'enemy' && distance < 12 ? 'shot' : kind)
    if (!sample) return
    if (this.voices.size >= 32) { const oldest = this.voices.values().next().value; oldest?.stop() }
    const source = c.createBufferSource(), gain = c.createGain(), nodes: AudioNode[] = [source, gain]
    source.buffer = sample
    source.playbackRate.value = kind === 'shot' || kind === 'enemy' ? .985 + Math.random() * .03 : kind === 'step' ? .88 + Math.random() * .24 : 1
    gain.gain.value = kind === 'shot' ? .62 : kind === 'enemy' ? .7 : kind === 'step' ? (quiet ? .18 : .5) : kind === 'hit' ? .16 : .42
    source.connect(gain)
    if (position) {
      const filter = c.createBiquadFilter(), panner = c.createPanner(); nodes.push(filter, panner)
      filter.type = 'lowpass'; filter.frequency.value = Math.max(1800, 14000 / (1 + distance * .08))
      panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse'; panner.refDistance = 4; panner.maxDistance = 80; panner.rolloffFactor = 1.2
      panner.setPosition(position.x, position.y, position.z)
      gain.connect(filter); filter.connect(panner); panner.connect(master)
    } else gain.connect(master)
    this.voices.add(source)
    source.onended = () => { this.voices.delete(source); nodes.forEach(node => node.disconnect()) }
    source.start()
  }
  stop() { for (const source of this.voices) { source.stop(); source.disconnect() } this.voices.clear() }
  dispose() { this.disposed = true; this.stop(); this.samples.clear(); this.master?.disconnect(); this.limiter?.disconnect(); void this.context?.close() }
}
