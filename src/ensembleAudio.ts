import {Sequencer, WorkletSynthesizer} from 'spessasynth_lib';
import processorUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url';
import {audibleSongTime} from './audioTiming';

export class EnsembleAudio {
  readonly context = new AudioContext();
  readonly output = this.context.createGain();
  readonly recordingDestination = this.context.createMediaStreamDestination();
  private synth?: WorkletSynthesizer;
  private sequencer?: Sequencer;
  private mediaSource?: MediaElementAudioSourceNode;
  private mediaElement?: HTMLAudioElement;
  private midiFile?: File;

  constructor() {
    this.output.connect(this.context.destination);
    this.output.connect(this.recordingDestination);
  }

  async resume() {
    if (this.context.state === 'closed') throw new Error('音频会话已关闭，请重新载入曲目。');
    if (this.context.state !== 'running') await this.context.resume();
  }

  async loadMidi(file: File) {
    if (this.sequencer && file === this.midiFile) return this.sequencer.duration;
    if (this.sequencer) this.sequencer.pause();
    if (this.synth) this.synth.destroy();
    this.sequencer = undefined;
    this.synth = undefined;
    if (!this.context.audioWorklet) throw new Error('当前浏览器不支持 AudioWorklet，无法播放完整合奏 MIDI。');
    try {
      const [soundFontResponse, midiBuffer] = await Promise.all([
        fetch('/soundfonts/MS-Basic.sf3'), file.arrayBuffer(),
      ]);
      if (!soundFontResponse.ok) throw new Error(`音源加载失败（${soundFontResponse.status}），请检查网络后刷新重试。`);
      const soundFont = await soundFontResponse.arrayBuffer();
      const header = new TextDecoder().decode(soundFont.slice(0, 4));
      if (header !== 'RIFF' && header !== 'RIFS') {
        throw new Error('音源文件无效，请检查网络后刷新重试。');
      }
      await this.context.audioWorklet.addModule(processorUrl);
      // The default is 17 stereo outputs (16 dry channels + effects). oneOutput
      // uses a 34-channel node, which exceeds the Web Audio 32-channel limit.
      const synth = new WorkletSynthesizer(this.context);
      synth.connect(this.output);
      this.synth = synth;
      await synth.isReady;
      await synth.soundBankManager.addSoundBank(soundFont, 'local-ms-basic');
      const sequencer = new Sequencer(synth,{skipToFirstNoteOn:false});
      this.sequencer = sequencer;
      const loaded = new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('MIDI 合奏解析超时。')), 45000);
        sequencer.eventHandler.addEvent('songChange', 'summer-song-ready', midi => {
          window.clearTimeout(timeout);
          if (!midi) { reject(new Error('MIDI 合奏没有可播放内容。')); return; }
          resolve();
        });
        sequencer.eventHandler.addEvent('midiError', 'summer-song-error', error => {
          window.clearTimeout(timeout);
          reject(error);
        });
      });
      sequencer.loadNewSongList([{binary: midiBuffer, fileName: file.name}]);
      await loaded;
      sequencer.loopCount = 0;
      this.midiFile = file;
      return sequencer.duration;
    } catch (error) {
      this.sequencer = undefined;
      this.synth?.destroy();
      this.synth = undefined;
      this.midiFile = undefined;
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  attachMediaElement(element: HTMLAudioElement) {
    if (this.mediaElement === element) return;
    this.mediaElement?.pause();
    this.mediaSource?.disconnect();
    this.mediaSource = this.context.createMediaElementSource(element);
    this.mediaSource.connect(this.output);
    this.mediaElement = element;
  }

  detachMediaElement(element?: HTMLAudioElement) {
    if (element && this.mediaElement !== element) return;
    this.mediaElement?.pause();
    this.mediaSource?.disconnect();
    this.mediaSource = undefined;
    this.mediaElement = undefined;
  }

  get currentTime() {
    return this.mediaElement?.currentTime ?? this.sequencer?.currentTime ?? null;
  }

  visualTime(recording:boolean) {
    const time=this.currentTime;
    if(time===null||this.context.state!=='running')return time;
    const paused=this.mediaElement?this.mediaElement.paused:this.sequencer?.paused;
    if(paused)return time;
    return audibleSongTime(time,this.context.currentTime,performance.now(),
      this.context.getOutputTimestamp?.(),this.mediaElement?.playbackRate??this.sequencer?.playbackRate??1,
      recording,(this.context.baseLatency||0)+(this.context.outputLatency||0));
  }

  get hasSequencer() { return !!this.sequencer; }
  get ended() { return this.mediaElement?.ended ?? this.sequencer?.isFinished ?? false; }
  get audioStream() { return this.recordingDestination.stream; }

  seek(seconds: number) {
    if (this.sequencer) this.sequencer.currentTime = seconds;
    if (this.mediaElement) this.mediaElement.currentTime = seconds;
  }

  async play(seconds: number, playbackRate: number) {
    await this.resume();
    if (this.sequencer && !this.mediaElement) {
      this.sequencer.playbackRate = playbackRate;
      this.sequencer.currentTime = seconds;
      this.sequencer.play();
    }
    if (this.mediaElement) {
      this.sequencer?.pause();
      this.mediaElement.currentTime = seconds;
      this.mediaElement.playbackRate = playbackRate;
      await this.mediaElement.play();
    }
  }

  pause() {
    this.sequencer?.pause();
    this.mediaElement?.pause();
  }

  close() {
    this.pause();
    this.synth?.destroy();
    this.mediaSource?.disconnect();
    void this.context.close();
  }
}
