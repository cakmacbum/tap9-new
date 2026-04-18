'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Volume2, VolumeX, User, Play, RotateCcw, Users } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Types
type ScreenState = 'login' | 'game' | 'gameover';
type SymbolType = 'gold' | 'virus' | 'heart' | 'bad' | 'shield';

interface GameSymbol {
  id: number;
  type: SymbolType;
  cellIndex: number;
  expiresAt: number;
  createdAt: number;
}

interface FloatingText {
  id: number;
  text: string;
  color: string;
}

// Config
const MAX_HP = 3;

// Audio System
class AudioManager {
  ctx: AudioContext | null = null;
  masterGain: GainNode | null = null;
  musicOsc: OscillatorNode | null = null;
  musicGain: GainNode | null = null;
  heartbeatOsc: OscillatorNode | null = null;
  heartbeatGain: GainNode | null = null;
  isMuted = false;
  heartbeatInterval: NodeJS.Timeout | null = null;
  tempo = 60; // Base tempo for background
  
  init() {
    if (this.ctx) return;
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    this.ctx = new AudioContextClass();
    this.masterGain = this.ctx.createGain();
    this.masterGain.connect(this.ctx.destination);
    this.updateMute(this.isMuted);
  }

  updateMute(muted: boolean) {
    this.isMuted = muted;
    if (this.masterGain) {
      this.masterGain.gain.exponentialRampToValueAtTime(muted ? 0.001 : 1, this.ctx?.currentTime ? this.ctx.currentTime + 0.1 : 0);
    }
  }

  playTone(freqList: [number, number], type: OscillatorType, duration: number, vol = 1, tremolo = false) {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.type = type;
    osc.frequency.setValueAtTime(freqList[0], t);
    if (freqList[1]) {
      osc.frequency.exponentialRampToValueAtTime(freqList[1], t + duration);
    }
    
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.01, t + duration);
    
    // Tremolo effect for bad sounds
    if (tremolo) {
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 15; // 15Hz
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = vol * 0.8;
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      lfo.start(t);
      lfo.stop(t + duration);
    }

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration);
  }

  playCoin() { this.playTone([800, 1200], 'sine', 0.1, 0.5); }
  playVirus() { this.playTone([400, 200], 'sawtooth', 0.15, 0.4); }
  playHeart() { this.playTone([600, 1200], 'sine', 0.2, 0.4); }
  playBad() { this.playTone([300, 300], 'square', 0.2, 0.5, true); }
  playError() { this.playTone([150, 100], 'square', 0.1, 0.6); }
  
  playLevelUp() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [400, 500, 600].forEach((freq, i) => {
      setTimeout(() => this.playTone([freq, freq], 'sine', 0.1, 0.5), i * 100);
    });
  }

  playGameOver() { this.playTone([400, 100], 'sine', 0.8, 0.5); }

  startMusic() {
    if (!this.ctx || !this.masterGain) return;
    this.stopMusic();
    
    // Low tension drone
    const t = this.ctx.currentTime;
    this.musicOsc = this.ctx.createOscillator();
    this.musicGain = this.ctx.createGain();
    
    this.musicOsc.type = 'triangle';
    this.musicOsc.frequency.setValueAtTime(65, t); // C2
    
    this.musicGain.gain.setValueAtTime(0.2, t);
    
    this.musicOsc.connect(this.musicGain);
    this.musicGain.connect(this.masterGain);
    this.musicOsc.start();
    
    // Continuous arpeggiator / heartbeat effect using interval
    this.startHeartbeat(MAX_HP);
  }

  stopMusic() {
    if (this.musicOsc) {
      try { this.musicOsc.stop(); } catch(e) {}
      this.musicOsc = null;
    }
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  updateTempo(level: number) {
    this.tempo = Math.min(180, 60 + level * 5);
  }

  startHeartbeat(hp: number) {
    if (!this.ctx) return;
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    
    let baseBpm = hp === 1 ? 110 : (hp === 2 ? 80 : 60);
    const intervalMs = (60 / baseBpm) * 1000;
    
    this.heartbeatInterval = setInterval(() => {
      if (!this.ctx) return;
      // Dub-dub
      this.playTone([50, 40], 'sine', 0.1, hp === 1 ? 0.8 : 0.3);
      setTimeout(() => this.playTone([55, 45], 'sine', 0.1, hp === 1 ? 0.7 : 0.2), 150);
    }, intervalMs);
  }

  playShieldCollect() {
    if (this.isMuted) return;
    this.playTone([400, 800], 'sine', 0.05, 0.2);
    setTimeout(() => this.playTone([800, 1200], 'sine', 0.05, 0.2), 50);
    setTimeout(() => this.playTone([1200, 1600], 'sine', 0.05, 0.2), 100);
  }
  
  playShieldBreak() {
    if (this.isMuted) return;
    this.playTone([1200, 300], 'sine', 0.2, 0.3);
    this.playTone([800, 200], 'sawtooth', 0.2, 0.2);
  }
}


const audioMgr = new AudioManager();

const getLevelConfig = (lvl: number) => {
  let duration = 3000;
  if (lvl >= 96) duration = 320;
  else if (lvl >= 91) duration = 360;
  else if (lvl >= 86) duration = 400;
  else if (lvl >= 81) duration = 450;
  else if (lvl >= 76) duration = 500;
  else if (lvl >= 71) duration = 550;
  else if (lvl >= 66) duration = 600;
  else if (lvl >= 61) duration = 700;
  else if (lvl >= 56) duration = 800;
  else if (lvl >= 51) duration = 900;
  else if (lvl >= 46) duration = 1000;
  else if (lvl >= 41) duration = 1100;
  else if (lvl >= 36) duration = 1200;
  else if (lvl >= 31) duration = 1400;
  else if (lvl >= 26) duration = 1600;
  else if (lvl >= 21) duration = 1800;
  else if (lvl >= 16) duration = 2000;
  else if (lvl >= 11) duration = 2200;
  else if (lvl >= 6) duration = 2500;

  let interval = 2800;
  if (lvl >= 86) interval = 500;
  else if (lvl >= 76) interval = 650;
  else if (lvl >= 66) interval = 800;
  else if (lvl >= 56) interval = 1000;
  else if (lvl >= 46) interval = 1200;
  else if (lvl >= 36) interval = 1400;
  else if (lvl >= 26) interval = 1700;
  else if (lvl >= 16) interval = 2000;
  else if (lvl >= 6) interval = 2400;

  let maxSymbols = 1;
  if (lvl >= 81) maxSymbols = 7;
  else if (lvl >= 61) maxSymbols = 6;
  else if (lvl >= 41) maxSymbols = 5;
  else if (lvl >= 21) maxSymbols = 4;
  else if (lvl >= 11) maxSymbols = 3;
  else if (lvl >= 7) maxSymbols = 3;
  else if (lvl >= 4) maxSymbols = 2;

  return { duration, interval, maxSymbols };
};

const getSpawnType = (lvl: number, currentSymbols: GameSymbol[]): SymbolType => {
  let pGold = 80, pVirus = 20, pHeart = 0, pBad = 0;
  
  if (lvl >= 81) { pGold = 30; pVirus = 30; pHeart = 15; pBad = 25; }
  else if (lvl >= 61) { pGold = 35; pVirus = 30; pHeart = 15; pBad = 20; }
  else if (lvl >= 41) { pGold = 40; pVirus = 30; pHeart = 13; pBad = 17; }
  else if (lvl >= 21) { pGold = 45; pVirus = 28; pHeart = 12; pBad = 15; }
  else if (lvl >= 10) { pGold = 50; pVirus = 25; pHeart = 12; pBad = 13; }
  else if (lvl >= 7) { pGold = 55; pVirus = 25; pHeart = 10; pBad = 10; }
  else if (lvl >= 4) { pGold = 65; pVirus = 25; pHeart = 10; pBad = 0; }

  const hasHeart = currentSymbols.some(s => s.type === 'heart');
  const hasBad = currentSymbols.some(s => s.type === 'bad');

  if (hasHeart) { pGold += pBad; pBad = 0; }
  if (hasBad) { pGold += pHeart; pHeart = 0; }

  if (lvl >= 10) {
    const counts: Record<SymbolType, number> = { gold: 0, virus: 0, heart: 0, bad: 0, shield: 0 };
    currentSymbols.forEach(s => counts[s.type]++);
    if (counts.gold >= 2) { pVirus += pGold; pGold = 0; }
    if (counts.virus >= 2) { pGold += pVirus; pVirus = 0; }
    if (counts.heart >= 2) { pGold += pHeart; pHeart = 0; }
    if (counts.bad >= 2) { pGold += pBad; pBad = 0; }
  }

  const total = pGold + pVirus + pHeart + pBad;
  let r = Math.random() * total;

  if (r < pGold) return 'gold';
  r -= pGold;
  if (r < pVirus) return 'virus';
  r -= pVirus;
  if (r < pHeart) return 'heart';
  return 'bad';
};

export default function GameApp() {
  const [screen, setScreen] = useState<ScreenState>('login');
  const [username, setUsername] = useState('');
  const [topScore, setTopScore] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  
  // Game State
  const [score, setScoreState] = useState(0);
  const [hp, setHpState] = useState(MAX_HP);
  const [level, setLevelState] = useState(1);
  const [symbols, setSymbolsState] = useState<GameSymbol[]>([]);
  const [combo, setComboState] = useState(0);
  const [comboBadge, setComboBadge] = useState<string | null>(null);
  const [hasShield, setHasShieldState] = useState(false);
  const [shakeClass, setShakeClass] = useState('');
  const [bossState, setBossState] = useState<{active: boolean, durationLeft: number, max: number} | null>(null);
  
  const [flashCell, setFlashCell] = useState<{index: number, type: 'red' | 'white'} | null>(null);
  const [screenFlash, setScreenFlash] = useState<'red' | 'white' | 'green' | null>(null);
  const [levelUpText, setLevelUpText] = useState(false);
  const [floatingTexts, setFloatingTexts] = useState<FloatingText[]>([]);
  
  const screenRef = useRef<ScreenState>('login');
  const scoreRef = useRef(0);
  const hpRef = useRef(MAX_HP);
  const levelRef = useRef(1);
  const symbolsRef = useRef<GameSymbol[]>([]);
  const comboRef = useRef(0);
  const hasShieldRef = useRef(false);
  const bossRef = useRef<{active: boolean, expiresAt: number} | null>(null);
  
  const lastSpawnRef = useRef(0);
  const frameRef = useRef<number | null>(null);
  const nextSymbolId = useRef(1);
  const nextFloatId = useRef(1);

  const setScore = useCallback((v: number | ((prev: number) => number)) => {
    setScoreState(prev => { const val = typeof v === 'function' ? v(prev) : v; scoreRef.current = val; return val; });
  }, []);
  const setHp = useCallback((v: number | ((prev: number) => number)) => {
    setHpState(prev => { const val = typeof v === 'function' ? v(prev) : v; hpRef.current = val; return val; });
  }, []);
  const setLevel = useCallback((v: number | ((prev: number) => number)) => {
    setLevelState(prev => { const val = typeof v === 'function' ? v(prev) : v; levelRef.current = val; return val; });
  }, []);
  const setSymbols = useCallback((v: GameSymbol[] | ((prev: GameSymbol[]) => GameSymbol[])) => {
    setSymbolsState(prev => { const val = typeof v === 'function' ? v(prev) : v; symbolsRef.current = val; return val; });
  }, []);
  const setCombo = useCallback((v: number | ((prev: number) => number)) => {
    setComboState(prev => { const val = typeof v === 'function' ? v(prev) : v; comboRef.current = val; return val; });
  }, []);
  const setHasShield = useCallback((v: boolean | ((prev: boolean) => boolean)) => {
    setHasShieldState(prev => { const val = typeof v === 'function' ? v(prev) : v; hasShieldRef.current = val; return val; });
  }, []);

  const applyShake = useCallback((lvl: number) => {
      let intensity = 'subtle';
      if (lvl >= 61) intensity = 'intense';
      else if (lvl >= 31) intensity = 'strong';
      else if (lvl >= 11) intensity = 'medium';
      setShakeClass(`animate-shake-${intensity}`);
      setTimeout(() => setShakeClass(''), 400);
  }, []);

  const breakCombo = useCallback(() => {
      if (comboRef.current > 0) {
         setCombo(0);
         setComboBadge('LOST');
         setTimeout(() => setComboBadge(curr => curr === 'LOST' ? null : curr), 1000);
      }
  }, [setCombo]);

  useEffect(() => { screenRef.current = screen; }, [screen]);

  // Initialization
  useEffect(() => {
    const savedName = localStorage.getItem('reflex_name');
    if (savedName) {
      setUsername(savedName);
      const ts = localStorage.getItem(`reflex_top_${savedName}`);
      if (ts) setTopScore(parseInt(ts, 10));
    }
  }, []);

  const handleMuteToggle = () => {
    const newMuted = !isMuted;
    setIsMuted(newMuted);
    audioMgr.updateMute(newMuted);
  };

  const addFloatingText = (text: string, color: string) => {
    const id = nextFloatId.current++;
    setFloatingTexts(prev => [...prev, { id, text, color }]);
    setTimeout(() => {
      setFloatingTexts(prev => prev.filter(t => t.id !== id));
    }, 1000);
  };

  const triggerError = useCallback((isShort: boolean = false) => {
    if (navigator.vibrate) {
      navigator.vibrate(isShort ? 30 : Math.min(levelRef.current * 20 + 50, 200));
    }
    setScreenFlash('red');
    setTimeout(() => setScreenFlash(null), 150);
    audioMgr.playError();
  }, []);

  // Main Loop for Logic
  const loop = useCallback(function loopFn() {
    if (screenRef.current !== 'game') {
      frameRef.current = requestAnimationFrame(loopFn);
      return;
    }

    const now = Date.now();
    const config = getLevelConfig(levelRef.current);
    const currentSymbols = symbolsRef.current;
    let hasChanges = false;
    
    // Check Boss Round Expiration
    if (bossRef.current?.active) {
       const timeLeft = bossRef.current.expiresAt - now;
       if (timeLeft <= 0) {
           bossRef.current = null;
           setBossState(null);
           setHp(prev => Math.min(MAX_HP, prev + 1));
           setScore(prev => prev + 20);
           
           const id = nextFloatId.current++;
           setFloatingTexts(prev => [...prev, { id, text: 'BOSS CLEARED! 💪', color: 'var(--color-green)' }]);
           setTimeout(() => setFloatingTexts(prev => prev.filter(t => t.id !== id)), 2000);
           
           setScreenFlash('green');
           setTimeout(() => setScreenFlash(null), 150);
       } else {
           setBossState({ active: true, durationLeft: timeLeft, max: 10000 });
       }
    }
    
    // 1. Expirations
    const keep: GameSymbol[] = [];
    const expired: GameSymbol[] = [];

    for (const s of currentSymbols) {
      if (now >= s.expiresAt) expired.push(s);
      else keep.push(s);
    }

    if (expired.length > 0) {
      let damage = 0;
      expired.forEach(s => {
        if (s.type === 'gold') {
          damage += 1;
          setFlashCell({ index: s.cellIndex, type: 'red' });
          setTimeout(() => setFlashCell(curr => curr?.index === s.cellIndex ? null : curr), 150);
          
          breakCombo();
          
          const id = nextFloatId.current++;
          setFloatingTexts(prev => [...prev, { id, text: '-1', color: 'var(--color-red)' }]);
          setTimeout(() => setFloatingTexts(prev => prev.filter(t => t.id !== id)), 1000);
        }
      });

      if (damage > 0) {
          if (hasShieldRef.current) {
              setHasShield(false);
              audioMgr.playShieldBreak();
              damage = 0;
              const id = nextFloatId.current++;
              setFloatingTexts(prev => [...prev, { id, text: '🛡️ BLOCKED!', color: '#2979FF' }]);
              setTimeout(() => setFloatingTexts(prev => prev.filter(t => t.id !== id)), 1000);
          }
      }
      
      if (damage > 0) {
        if (navigator.vibrate) navigator.vibrate(50);
        setScreenFlash('red');
        setTimeout(() => setScreenFlash(null), 150);
        audioMgr.playError();
        setHp(prev => {
            const nextHp = prev - damage;
            if (nextHp === 1 && prev > 1) applyShake(1);
            return nextHp;
        });
      }
      symbolsRef.current = keep;
      hasChanges = true;
    }

    // 2. Spawn Symbol
    let currentInterval = config.interval;
    let maxS = config.maxSymbols;
    
    if (bossRef.current?.active) {
       currentInterval *= 0.8;
       maxS += 1;
    }

    if (now - lastSpawnRef.current >= currentInterval) {
      if (symbolsRef.current.length < maxS) {
        const occupied = symbolsRef.current.map(s => s.cellIndex);
        const empty = [0,1,2,3,4,5,6,7,8].filter(i => !occupied.includes(i));
        if (empty.length > 0) {
          const targetCell = empty[Math.floor(Math.random() * empty.length)];
          
          let type: SymbolType = 'gold';
          if (bossRef.current?.active) {
             type = Math.random() > 0.5 ? 'bad' : 'virus';
          } else {
             if (levelRef.current >= 5 && Math.random() < 0.05) {
                type = 'shield';
             } else {
                type = getSpawnType(levelRef.current, symbolsRef.current);
             }
          }
          
          let curDuration = config.duration;
          if (bossRef.current?.active) curDuration *= 0.8;
          
          const newSymbol: GameSymbol = {
            id: nextSymbolId.current++,
            type,
            cellIndex: targetCell,
            createdAt: now,
            expiresAt: now + curDuration
          };
          
          symbolsRef.current = [...symbolsRef.current, newSymbol];
          lastSpawnRef.current = now;
          hasChanges = true;
        }
      }
    }

    if (hasChanges) {
      setSymbolsState(symbolsRef.current);
    }

    frameRef.current = requestAnimationFrame(loopFn);
  }, [setHp, applyShake, breakCombo, setScore, setHasShield]);

  useEffect(() => {
    if (screen === 'game') {
      lastSpawnRef.current = Date.now();
      frameRef.current = requestAnimationFrame(loop);
      return () => {
        if (frameRef.current) cancelAnimationFrame(frameRef.current);
      };
    }
  }, [screen, loop]);

  const endGame = useCallback(() => {
    setScreen('gameover');
    audioMgr.stopMusic();
    audioMgr.playGameOver();
    
    if (scoreRef.current > topScore) {
      setTopScore(scoreRef.current);
      localStorage.setItem(`reflex_top_${username}`, scoreRef.current.toString());
    }
  }, [topScore, username]);

  // HP Monitor
  useEffect(() => {
    if (screen === 'game') {
      audioMgr.startHeartbeat(hp);
      if (hp <= 0) {
        endGame();
      }
    }
  }, [hp, screen, endGame]);

  const startGame = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!username.trim()) return;
    
    // Save User
    localStorage.setItem('reflex_name', username);
    const ts = localStorage.getItem(`reflex_top_${username}`);
    setTopScore(ts ? parseInt(ts, 10) : 0);
    
    audioMgr.init();
    
    setScore(0);
    setHp(MAX_HP);
    setLevel(1);
    setSymbols([]);
    setCombo(0);
    setHasShield(false);
    setBossState(null);
    bossRef.current = null;
    setFloatingTexts([]);
    lastSpawnRef.current = Date.now();
    setScreen('game');
    
    audioMgr.startMusic();
    audioMgr.updateTempo(1);
  };

  const handleTap = (index: number) => {
    if (screen !== 'game') return;

    const symbol = symbolsRef.current.find(s => s.cellIndex === index);
    
    const processWrongTap = (isBadYellow: boolean) => {
        breakCombo();
        if (hasShieldRef.current) {
            setHasShield(false);
            audioMgr.playShieldBreak();
            addFloatingText('🛡️ BLOCKED!', '#2979FF');
            return;
        }
        const dmg = isBadYellow ? 2 : 1;
        setHp(prev => {
           const nHp = Math.max(0, prev - dmg);
           if (nHp === 1 && prev > 1) applyShake(1);
           return nHp;
        });
        triggerError(isBadYellow);
        if (isBadYellow) applyShake(levelRef.current);
        setFlashCell({ index, type: 'red' });
        addFloatingText(`-${dmg} HP`, 'var(--color-red)');
    };

    if (!symbol) {
      processWrongTap(false); // empty tap
    } else {
      // Remove symbol immediately
      setSymbols(prev => prev.filter(s => s.id !== symbol.id));
      
      if (symbol.type === 'shield') {
          audioMgr.playShieldCollect();
          setHasShield(true);
          setFlashCell({ index, type: 'white' });
          addFloatingText('+🛡️ SHIELDED', '#2979FF');
      }
      else if (symbol.type === 'gold') {
        audioMgr.playCoin();
        setFlashCell({ index, type: 'white' });
        
        const elapsed = Date.now() - symbol.createdAt;
        const totalDur = symbol.expiresAt - symbol.createdAt;
        let pts = 1; let txt = '+1'; let col = '#b8860b';
        
        if (elapsed < totalDur * 0.2) { pts = 3; txt = '+3 ⚡'; col = '#ffff00'; }
        else if (elapsed < totalDur * 0.5) { pts = 2; txt = '+2'; col = 'var(--color-gold)'; }
        
        const oldCombo = comboRef.current;
        const newCombo = oldCombo + 1;
        setCombo(newCombo);
        
        let multi = 1;
        if (newCombo >= 12) multi = 5;
        else if (newCombo >= 8) multi = 4;
        else if (newCombo >= 5) multi = 3;
        else if (newCombo >= 3) multi = 2;
        
        const oldMulti = oldCombo >= 12 ? 5 : oldCombo >= 8 ? 4 : oldCombo >= 5 ? 3 : oldCombo >= 3 ? 2 : 1;
        
        if (multi > oldMulti) {
            setComboBadge(`COMBO x${multi}!`);
            setTimeout(() => setComboBadge(curr => curr === `COMBO x${multi}!` ? null : curr), 1500);
        }
        
        const scoreDiff = pts * multi;
        const curScore = scoreRef.current;
        const newScore = curScore + scoreDiff;
        setScore(newScore);
        addFloatingText(txt, col);
        
        const curLvl = Math.floor(curScore / 10) + 1;
        const nextLvl = Math.floor(newScore / 10) + 1;
        
        if (nextLvl > curLvl) {
            setLevel(nextLvl);
            audioMgr.updateTempo(nextLvl);
            
            if (nextLvl % 10 === 0) {
                bossRef.current = { active: true, expiresAt: Date.now() + 10000 };
                setBossState({ active: true, durationLeft: 10000, max: 10000 });
                setSymbols([]);
                setScreenFlash('red');
                audioMgr.playError();
                setTimeout(() => audioMgr.playError(), 300);
            } else {
                audioMgr.playLevelUp();
                setLevelUpText(true);
                setScreenFlash('white');
                setTimeout(() => setScreenFlash(null), 150);
                setTimeout(() => setLevelUpText(false), 800);
            }
        }
      } 
      else if (symbol.type === 'heart') {
        audioMgr.playHeart();
        setFlashCell({ index, type: 'white' });
        setHp(prev => Math.min(MAX_HP, prev + 1));
        addFloatingText('+1 HP', 'var(--color-green)');
      }
      else if (symbol.type === 'virus') {
        audioMgr.playVirus();
        processWrongTap(false);
      }
      else if (symbol.type === 'bad') {
        audioMgr.playBad();
        processWrongTap(true);
      }
    }

    setTimeout(() => {
      setFlashCell(curr => curr?.index === index ? null : curr);
    }, 150);
  };

  // Background Particles
  const [particles, setParticles] = useState<React.ReactNode[]>([]);
  
  useEffect(() => {
    const generatedParticles = Array.from({length: 15}).map((_, i) => (
      <div 
        key={`p-${i}`}
        className="absolute w-2 h-2 rounded-full bg-white animate-floatParticle"
        style={{
          left: `${Math.random() * 100}%`,
          animationDuration: `${Math.random() * 5 + 5}s`,
          animationDelay: `${Math.random() * 5}s`
        }}
      />
    ));
    setParticles(generatedParticles);
  }, []);

  return (
    <div className={`relative w-full h-full min-h-screen flex flex-col items-center justify-center transition-colors duration-150
      ${screenFlash === 'white' ? 'bg-white/40' : ''}`}>
      
      {/* Screen Flashes */}
      {screenFlash === 'red' && <div className="flash-red-overlay" />}

      {/* Background Layer */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
         {particles}
      </div>

      {/* Global Sound Toggle for non-game screens */}
      {screen !== 'game' && (
        <button 
          onClick={handleMuteToggle}
          className="absolute top-4 right-4 z-50 p-3 rounded-full bento-card hover:bg-white/10 active:scale-95 transition-transform"
        >
          {isMuted ? <VolumeX className="text-white/60" /> : <Volume2 className="text-white" />}
        </button>
      )}

      <AnimatePresence mode="wait">
        
        {/* LOGIN SCREEN */}
        {screen === 'login' && (
          <motion.div 
            key="login"
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, filter: 'blur(10px)' }}
            className="z-10 w-[90%] max-w-sm glass-card rounded-2xl p-8 flex flex-col items-center shadow-2xl"
          >
            <div className="text-5xl mb-2">☄️</div>
            <h1 className="text-3xl font-bold bg-gradient-to-r from-purple-400 to-teal-400 bg-clip-text text-transparent mb-8 text-center uppercase tracking-widest">
              Reflex Tap
            </h1>

            <form onSubmit={startGame} className="w-full flex flex-col gap-4">
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" size={20} />
                <input 
                  type="text" 
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter Username"
                  maxLength={12}
                  className="w-full bg-white/5 border border-white/20 rounded-xl py-3 pl-10 pr-4 text-white focus:outline-none focus:border-purple-400 transition-colors placeholder:text-white/30"
                />
              </div>
              
              {topScore > 0 && username && localStorage.getItem(`reflex_top_${username}`) && (
                <div className="text-center text-sm text-[var(--color-gold)] mt-2">
                  Personal Best: {topScore}
                </div>
              )}

              <button 
                type="submit"
                disabled={!username.trim()}
                className="mt-4 w-full bg-gradient-to-r from-purple-600 to-blue-600 py-4 rounded-xl font-bold tracking-wider uppercase text-sm disabled:opacity-50 flex items-center justify-center gap-2 hover:from-purple-500 hover:to-blue-500 active:scale-[0.98] transition-all"
              >
                <Play size={18} fill="currentColor" />
                Start Game
              </button>
            </form>
          </motion.div>
        )}

        {/* GAME SCREEN */}
        {screen === 'game' && (
          <motion.div 
            key="game"
            id="game-screen"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.1 }}
            className="z-10 bg-transparent"
          >
            {/* HUD Bar */}
            <div className="hud flex items-center justify-between gap-2 bento-card rounded-2xl bg-black/30 overflow-x-auto shrink-0 z-10">
              <div className="flex flex-col justify-center">
                <div className="hud-label text-white/50 uppercase tracking-widest font-bold">Player</div>
                <div className="hud-value font-bold text-white truncate max-w-[80px]">{username}</div>
              </div>
              <div className="flex flex-col justify-center">
                <div className="hud-label text-white/50 uppercase tracking-widest font-bold">Top</div>
                <div className="hud-value font-bold text-[var(--color-gold)]">{topScore}</div>
              </div>
              <div className={`flex flex-col justify-center items-center px-3 py-1 rounded-lg transition-all duration-300 ${combo >= 3 ? 'bg-amber-500/20 shadow-[0_0_10px_rgba(255,184,0,0.4)]' : 'opacity-50'}`}>
                <div className="hud-label text-amber-500/70 uppercase tracking-widest font-bold">Combo</div>
                <div className="hud-value font-black text-amber-500">🔥 x{combo >= 12 ? 5 : combo >= 8 ? 4 : combo >= 5 ? 3 : combo >= 3 ? 2 : 1}</div>
              </div>
              <div className="flex flex-col justify-center text-right">
                <div className="hud-label text-white/50 uppercase tracking-widest font-bold">Level</div>
                <div className="hud-value font-bold text-[var(--color-purple)]">{level < 10 ? `0${level}` : level}</div>
              </div>
              <div className="flex flex-col justify-center text-right">
                <div className="hud-label text-white/50 uppercase tracking-widest font-bold">Score</div>
                <div className="hud-value font-bold text-white">{score}</div>
              </div>
            </div>

            {/* Float Texts Layer */}
            <div className="absolute inset-0 pointer-events-none z-50">
              {floatingTexts.map(ft => (
                <div 
                  key={ft.id}
                  className="absolute left-1/2 top-[40%] -translate-x-1/2 -translate-y-1/2 text-[clamp(1.5rem,6vw,2.5rem)] font-black animate-float-up text-shadow"
                  style={{ color: ft.color, textShadow: '0 2px 10px rgba(0,0,0,0.8)' }}
                >
                  {ft.text}
                </div>
              ))}
            </div>

            {/* Level Up & Banners */}
            <AnimatePresence>
              {levelUpText && !bossState?.active && (
                <motion.div 
                  initial={{ scale: 0.5, opacity: 0, y: 0 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 1.5, opacity: 0, y: 0 }}
                  className="levelup-banner"
                >
                  <h2 className="font-black italic bg-gradient-to-t from-[var(--color-gold)] to-yellow-200 bg-clip-text text-transparent drop-shadow-2xl">
                    LEVEL UP! ⚡
                  </h2>
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence>
              {comboBadge && !bossState?.active && (
                <motion.div 
                  initial={{ scale: 0.5, opacity: 0, y: 0 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 1.2, opacity: 0, y: 0 }}
                  className="levelup-banner top-[60%]"
                >
                  <h3 className={`font-black italic bg-clip-text text-transparent drop-shadow-lg ${comboBadge === 'LOST' ? 'bg-gray-400 drop-shadow-none' : 'bg-gradient-to-t from-orange-600 to-amber-300 drop-shadow-[0_0_15px_rgba(255,109,0,0.6)]'}`}>
                    {comboBadge}
                  </h3>
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence>
              {bossState?.active && bossState.durationLeft > bossState.max - 1500 && (
                <motion.div 
                  initial={{ scale: 0.5, opacity: 0, y: 0 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 1.5, opacity: 0, y: 0 }}
                  className="levelup-banner"
                >
                  <h2 className="text-[clamp(2.5rem,8vw,5rem)] font-black italic text-red-500 drop-shadow-[0_0_30px_rgba(255,0,0,0.8)]">
                    ⚠️ BOSS ROUND!
                  </h2>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Center Grid Area */}
            <div className={`grid-wrap ${shakeClass}`}>
              
              {bossState?.active && (
                 <div className="absolute top-[80px] left-1/2 -translate-x-1/2 w-[80%] max-w-[400px] pointer-events-none z-20">
                     <div className="w-full h-3 bg-red-950 rounded-full overflow-hidden border border-red-500/50 shadow-[0_0_15px_rgba(255,0,0,0.4)]">
                         <div className="h-full bg-red-500 transition-all duration-100 ease-linear" style={{ width: `${(bossState.durationLeft / bossState.max) * 100}%` }}></div>
                     </div>
                     <div className={`text-center font-black text-xl mt-1 drop-shadow-md transition-colors 
                        ${bossState.durationLeft > 7000 ? 'text-green-400' : bossState.durationLeft > 4000 ? 'text-yellow-400' : 'text-red-500 drop-shadow-[0_0_10px_rgba(255,0,0,0.8)]'}`}>
                         {(bossState.durationLeft / 1000).toFixed(1)}s
                     </div>
                 </div>
              )}

              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-0">
                 <div className="text-[15vw] sm:text-[80px] font-black text-white drop-shadow-[0_0_40px_var(--color-purple)] opacity-15 tracking-tighter whitespace-nowrap">LVL {level}</div>
              </div>

              <div className={`game-grid bg-black/20 rounded-[8%] shadow-[0_20px_50px_rgba(0,0,0,0.5)] z-10 border border-white/5 transition-all grid grid-cols-3 grid-rows-3
                  ${combo >= 12 ? 'glow-combo-12' : combo >= 8 ? 'glow-combo-8' : combo >= 5 ? 'glow-combo-5' : ''}`}>
                {Array.from({length: 9}).map((_, index) => {
                  const symbol = symbols.find(s => s.cellIndex === index);
                  const isFlashingRed = flashCell?.index === index && flashCell.type === 'red';
                  const isFlashingWhite = flashCell?.index === index && flashCell.type === 'white';
                  
                  return (
                    <div 
                      key={index} 
                      onPointerDown={() => handleTap(index)}
                      className={`cell grid-cell w-full h-full flex items-center justify-center relative overflow-hidden cursor-pointer touch-manipulation
                        ${isFlashingRed ? 'animate-flash-red' : ''}
                        ${isFlashingWhite ? 'animate-flash-white' : ''}
                      `}
                    >
                      {symbol && (
                        <div 
                           key={symbol.id}
                           className={`symbol animate-pop-in symbol-common ${
                             symbol.type === 'gold' ? `symbol-gold ${combo >= 5 ? 'coin-fire' : ''}` : 
                             symbol.type === 'virus' ? 'symbol-virus' : 
                             symbol.type === 'heart' ? 'symbol-virus border-dashed border-white' : 
                             symbol.type === 'shield' ? 'symbol-shield' :
                             'symbol-bad'
                           }`}
                        >
                          {symbol.type === 'gold' && <span className="drop-shadow-[0_0_15px_rgba(255,184,0,0.5)]">💰</span>}
                          {symbol.type === 'virus' && <span className="drop-shadow-[0_0_15px_rgba(0,200,83,0.5)]">🦠</span>}
                          {symbol.type === 'heart' && <span className="drop-shadow-[0_0_15px_rgba(0,200,83,0.8)]">💚</span>}
                          {symbol.type === 'shield' && <span className="drop-shadow-[0_0_15px_rgba(41,121,255,0.8)]">🛡️</span>}
                          {symbol.type === 'bad' && <span className="drop-shadow-[0_0_20px_rgba(255,109,0,0.8)]">☣️</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {combo >= 5 && !bossState?.active && (
                 <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[500px] h-0 pointer-events-none z-20">
                     <div className="fire-particle" style={{left: '10%', animationDelay: '0ms'}}></div>
                     <div className="fire-particle" style={{left: '25%', animationDelay: '150ms'}}></div>
                     <div className="fire-particle" style={{left: '45%', animationDelay: '300ms'}}></div>
                     <div className="fire-particle" style={{left: '60%', animationDelay: '450ms'}}></div>
                     <div className="fire-particle" style={{left: '80%', animationDelay: '600ms'}}></div>
                     <div className="fire-particle" style={{left: '90%', animationDelay: '750ms'}}></div>
                 </div>
              )}
            </div>

            {/* Decorative/Status Overlays */}
            <div className="player-avatar bento-card !rounded-full flex items-center justify-center pointer-events-none backdrop-blur-md bg-white/5 border border-white/10 shadow-lg">
               👤 {username}
            </div>
            
            <button 
              onClick={handleMuteToggle}
              className="status-bar bento-card !rounded-full flex items-center justify-center px-4 py-2 hover:bg-white/10 transition-colors pointer-events-auto"
            >
               {isMuted ? '🔇 MUTED' : '🔊 AUDIO ON'}
            </button>

            {/* HP Bar */}
            <div className="hp-bar-wrap z-10 flex flex-col justify-end">
                 <div className="flex justify-between items-end mb-1 px-1">
                     <span className="text-[10px] uppercase font-black tracking-widest text-white/50">Integrity</span>
                     <div className="flex gap-1 h-3 items-center">
                        <AnimatePresence>
                          {hasShield && (
                            <motion.div 
                              initial={{ scale: 0, rotate: -45 }}
                              animate={{ scale: 1, rotate: 0 }}
                              exit={{ scale: 0, opacity: 0, filter: 'blur(5px)' }}
                              className="mr-1 text-xs animate-pulse drop-shadow-[0_0_10px_#2979FF]"
                            >
                              🛡️
                            </motion.div>
                          )}
                        </AnimatePresence>
                        {Array.from({length: Math.max(0, hp)}).map((_, i) => (
                          <span key={i} className="text-[10px] text-red-500 block">❤️</span>
                        ))}
                     </div>
                 </div>
                 <div className="hp-bar shadow-inner">
                    <div 
                        className={`hp-bar-fill ${
                           hp >= 3 ? 'bg-[#00C853]' : 
                           hp === 2 ? 'bg-[#FFB800]' : 
                           'bg-[#F44336] animate-hp-pulse'
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, (hp / MAX_HP) * 100))}%` }}
                    />
                 </div>
            </div>
          </motion.div>
        )}

        {/* GAMEOVER SCREEN */}
        {screen === 'gameover' && (
          <motion.div 
            key="gameover"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            className="z-10 w-[90%] max-w-sm glass-card rounded-2xl p-8 flex flex-col items-center shadow-2xl relative overflow-hidden"
          >
            <div className="absolute -top-10 -right-10 w-40 h-40 bg-red-500/20 rounded-full blur-3xl pointer-events-none"></div>
            
            <h2 className="text-4xl font-black text-white mb-2 z-10 tracking-wider">GAME OVER</h2>
            <div className="text-white/60 text-sm uppercase tracking-widest mb-6 z-10">{username}</div>

            <div className="w-full bg-black/40 rounded-xl p-6 flex flex-col items-center mb-6 z-10 border border-white/10">
              <span className="text-xs text-white/50 uppercase tracking-widest mb-1">Final Score</span>
              <span className="text-6xl font-black text-[var(--color-gold)] drop-shadow-[0_0_20px_rgba(255,184,0,0.3)]">{score}</span>
              
              <div className="flex gap-4 mt-4 w-full">
                <div className="flex-1 text-center bg-white/5 rounded-lg py-2">
                  <div className="text-[10px] text-white/40 uppercase">Level</div>
                  <div className="text-xl font-bold text-purple-300">{level}</div>
                </div>
                {score >= topScore && score > 0 && (
                  <div className="flex-1 flex items-center justify-center bg-[var(--color-gold)]/20 rounded-lg py-2 border border-[var(--color-gold)]/30">
                    <div className="text-xs font-bold text-[var(--color-gold)] uppercase tracking-wider animate-pulse text-center">New Best!</div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3 w-full z-10">
              <button 
                onClick={(e) => startGame(e)}
                className="w-full bg-gradient-to-r from-teal-500 to-blue-500 py-4 rounded-xl font-bold tracking-wider uppercase text-sm flex items-center justify-center gap-2 hover:from-teal-400 hover:to-blue-400 active:scale-[0.98] transition-all shadow-[0_0_20px_rgba(0,188,212,0.3)]"
              >
                <RotateCcw size={18} />
                Play Again
              </button>
              
              <button 
                onClick={() => setScreen('login')}
                className="w-full bg-white/10 py-4 rounded-xl font-bold tracking-wider uppercase text-sm flex items-center justify-center gap-2 hover:bg-white/20 active:scale-[0.98] transition-all"
              >
                <Users size={18} />
                Change Player
              </button>
            </div>
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}
