import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { GoogleGenAI } from "@google/genai";

// --- Types & Constants ---

type GameState = "MENU" | "LOBBY" | "PLAYING" | "GAME_OVER";
type GameMode = "SINGLE" | "LOCAL_MULTI";

const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 800;

const PLAYER_SIZE = 30;
const BULLET_RADIUS = 4;
const PLAYER_SPEED = 5;
const BULLET_SPEED = 12;
const RELOAD_TIME = 20; // Frames
const MAX_HEALTH = 5;

// Colors
const COLOR_BG = "#050505";
const COLOR_P1 = "#00f3ff"; // Cyan
const COLOR_P2 = "#ff0055"; // Red/Pink
const COLOR_OBSTACLE = "#222";
const COLOR_PARTICLE_HIT = "#ffffff";

// Input Keys
const KEYS = {
  P1_UP: "KeyW",
  P1_DOWN: "KeyS",
  P1_LEFT: "KeyA",
  P1_RIGHT: "KeyD",
  P1_SHOOT: "Space", // or G
  P1_SHOOT_ALT: "KeyG",

  P2_UP: "ArrowUp",
  P2_DOWN: "ArrowDown",
  P2_LEFT: "ArrowLeft",
  P2_RIGHT: "ArrowRight",
  P2_SHOOT: "Enter",
  P2_SHOOT_ALT: "Numpad0",
};

interface Entity {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  color: string;
}

interface Player extends Entity {
  id: 1 | 2;
  angle: number; // in radians
  health: number;
  cooldown: number;
  score: number;
  isBot?: boolean;
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ownerId: 1 | 2;
  active: boolean;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface Obstacle {
  x: number;
  y: number;
  w: number;
  h: number;
}

// --- Helper Functions ---

const checkRectCollision = (r1: Entity | Obstacle, r2: Entity | Obstacle) => {
  return (
    r1.x < r2.x + r2.w &&
    r1.x + r1.w > r2.x &&
    r1.y < r2.y + r2.h &&
    r1.y + r1.h > r2.y
  );
};

const dist = (x1: number, y1: number, x2: number, y2: number) =>
  Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);

// --- Game Engine Hook ---

const useGameEngine = (
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  mode: GameMode,
  onGameOver: (winnerId: 1 | 2) => void
) => {
  const requestRef = useRef<number>();
  const inputRef = useRef<{ [key: string]: boolean }>({});
  
  // Game State Refs (Mutable for performance in game loop)
  const playersRef = useRef<Player[]>([]);
  const bulletsRef = useRef<Bullet[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const obstaclesRef = useRef<Obstacle[]>([]);

  // Initialize Game
  useEffect(() => {
    // Input Listeners
    const handleKeyDown = (e: KeyboardEvent) => {
      inputRef.current[e.code] = true;
      // Prevent scrolling with arrows/space
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
        e.preventDefault();
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      inputRef.current[e.code] = false;
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    // Setup entities
    playersRef.current = [
      {
        id: 1,
        x: 100,
        y: CANVAS_HEIGHT / 2 - PLAYER_SIZE / 2,
        w: PLAYER_SIZE,
        h: PLAYER_SIZE,
        vx: 0,
        vy: 0,
        angle: 0,
        health: MAX_HEALTH,
        cooldown: 0,
        score: 0,
        color: COLOR_P1,
        isBot: false,
      },
      {
        id: 2,
        x: CANVAS_WIDTH - 100 - PLAYER_SIZE,
        y: CANVAS_HEIGHT / 2 - PLAYER_SIZE / 2,
        w: PLAYER_SIZE,
        h: PLAYER_SIZE,
        vx: 0,
        vy: 0,
        angle: Math.PI,
        health: MAX_HEALTH,
        cooldown: 0,
        score: 0,
        color: COLOR_P2,
        isBot: mode === "SINGLE",
      },
    ];

    obstaclesRef.current = [
      { x: CANVAS_WIDTH / 2 - 25, y: 150, w: 50, h: 200 },
      { x: CANVAS_WIDTH / 2 - 25, y: CANVAS_HEIGHT - 350, w: 50, h: 200 },
      { x: 300, y: CANVAS_HEIGHT / 2 - 25, w: 50, h: 50 },
      { x: CANVAS_WIDTH - 350, y: CANVAS_HEIGHT / 2 - 25, w: 50, h: 50 },
    ];

    bulletsRef.current = [];
    particlesRef.current = [];

    // Game Loop
    const loop = () => {
      update();
      draw();
      requestRef.current = requestAnimationFrame(loop);
    };
    requestRef.current = requestAnimationFrame(loop);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [mode]);

  const update = () => {
    const players = playersRef.current;
    const bullets = bulletsRef.current;
    const particles = particlesRef.current;
    const obstacles = obstaclesRef.current;
    const keys = inputRef.current;

    // Update Players
    players.forEach((p) => {
      if (p.health <= 0) return;

      let dx = 0;
      let dy = 0;

      // Player 1 Controls
      if (p.id === 1) {
        if (keys[KEYS.P1_UP]) dy = -1;
        if (keys[KEYS.P1_DOWN]) dy = 1;
        if (keys[KEYS.P1_LEFT]) dx = -1;
        if (keys[KEYS.P1_RIGHT]) dx = 1;

        if ((keys[KEYS.P1_SHOOT] || keys[KEYS.P1_SHOOT_ALT]) && p.cooldown <= 0) {
          shoot(p);
        }
      } 
      // Player 2 Controls (or Bot)
      else if (p.id === 2) {
        if (p.isBot) {
          // Simple AI
          const target = players[0];
          if (target.health > 0) {
            // Move randomly but generally towards player
            // Keep some distance
            const d = dist(p.x, p.y, target.x, target.y);
            const angleToP1 = Math.atan2(target.y - p.y, target.x - p.x);
            
            // Smoother AI movement
            if (d > 400) {
               p.vx += Math.cos(angleToP1) * 0.5;
               p.vy += Math.sin(angleToP1) * 0.5;
            } else if (d < 200) {
               p.vx -= Math.cos(angleToP1) * 0.5;
               p.vy -= Math.sin(angleToP1) * 0.5;
            } else {
                // Strafe
                p.vx += Math.cos(angleToP1 + Math.PI/2) * 0.2;
                p.vy += Math.sin(angleToP1 + Math.PI/2) * 0.2;
            }
            
            // Cap velocity for AI so it doesn't fly off
            const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
            if (speed > PLAYER_SPEED) {
                p.vx = (p.vx / speed) * PLAYER_SPEED;
                p.vy = (p.vy / speed) * PLAYER_SPEED;
            }
            // Friction for AI
            p.vx *= 0.9;
            p.vy *= 0.9;

            // Aim
            p.angle = angleToP1;

            // Shoot if aligned roughly
            if (Math.abs(angleToP1 - Math.atan2(target.y - p.y, target.x - p.x)) < 0.2 && p.cooldown <= 0) {
                if (Math.random() > 0.05) shoot(p); // Add a little randomness
            }
          }
        } else {
          // Human P2
          if (keys[KEYS.P2_UP]) dy = -1;
          if (keys[KEYS.P2_DOWN]) dy = 1;
          if (keys[KEYS.P2_LEFT]) dx = -1;
          if (keys[KEYS.P2_RIGHT]) dx = 1;

          if ((keys[KEYS.P2_SHOOT] || keys[KEYS.P2_SHOOT_ALT]) && p.cooldown <= 0) {
            shoot(p);
          }
        }
      }

      // Normalization for keyboard diagonal movement
      if (!p.isBot) {
        if (dx !== 0 || dy !== 0) {
            const length = Math.sqrt(dx * dx + dy * dy);
            dx = (dx / length) * PLAYER_SPEED;
            dy = (dy / length) * PLAYER_SPEED;
            
            // Set velocity directly for snappy controls
            p.vx = dx;
            p.vy = dy;

            // Update facing angle based on movement if moving
            // p.angle = Math.atan2(dy, dx);
        } else {
            p.vx = 0;
            p.vy = 0;
        }

        // Aim logic for keyboard: 
        // If shooting, aim in last movement direction or default.
        // Actually, let's keep aims independent?
        // For simplicity in dual keyboard: Aim is velocity direction. 
        // If standing still, keep last angle.
        if (dx !== 0 || dy !== 0) {
             p.angle = Math.atan2(dy, dx);
        }
      }

      // Apply Velocity
      p.x += p.vx;
      p.y += p.vy;

      // Wall Collisions
      if (p.x < 0) p.x = 0;
      if (p.y < 0) p.y = 0;
      if (p.x + p.w > CANVAS_WIDTH) p.x = CANVAS_WIDTH - p.w;
      if (p.y + p.h > CANVAS_HEIGHT) p.y = CANVAS_HEIGHT - p.h;

      // Obstacle Collisions
      obstacles.forEach(obs => {
          if (checkRectCollision(p, obs)) {
              // Resolve collision simply by reverting position (imperfect but works for simple shapes)
              p.x -= p.vx;
              p.y -= p.vy;
          }
      });

      // Cooldown
      if (p.cooldown > 0) p.cooldown--;
    });

    // Update Bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx;
      b.y += b.vy;

      let hit = false;

      // Wall Hit
      if (b.x < 0 || b.x > CANVAS_WIDTH || b.y < 0 || b.y > CANVAS_HEIGHT) {
        hit = true;
      }

      // Obstacle Hit
      if (!hit) {
        for (const obs of obstacles) {
             // Simple point vs rect check for bullets
             if (b.x > obs.x && b.x < obs.x + obs.w && b.y > obs.y && b.y < obs.y + obs.h) {
                 hit = true;
                 createExplosion(b.x, b.y, b.color, 5);
                 break;
             }
        }
      }

      // Player Hit
      if (!hit) {
        for (const p of players) {
          if (p.id !== b.ownerId && p.health > 0) {
            if (
              b.x > p.x &&
              b.x < p.x + p.w &&
              b.y > p.y &&
              b.y < p.y + p.h
            ) {
              hit = true;
              p.health--;
              createExplosion(b.x, b.y, b.color, 15);
              createExplosion(b.x, b.y, p.color, 10);
              
              if (p.health <= 0) {
                // Game Over logic triggers after a brief delay usually, 
                // but here we just call the callback
                onGameOver(b.ownerId);
              }
            }
          }
        }
      }

      if (hit) {
        bullets.splice(i, 1);
      }
    }

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life--;
      if (p.life <= 0) {
        particles.splice(i, 1);
      }
    }
  };

  const shoot = (p: Player) => {
    p.cooldown = RELOAD_TIME;
    // Spawn bullet at center of player
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    
    // Offset slightly in direction of aim
    const bx = cx + Math.cos(p.angle) * (PLAYER_SIZE * 0.8);
    const by = cy + Math.sin(p.angle) * (PLAYER_SIZE * 0.8);

    bulletsRef.current.push({
      x: bx,
      y: by,
      vx: Math.cos(p.angle) * BULLET_SPEED,
      vy: Math.sin(p.angle) * BULLET_SPEED,
      ownerId: p.id,
      active: true,
      color: p.color,
    });
  };

  const createExplosion = (x: number, y: number, color: string, count: number) => {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 3 + 1;
      particlesRef.current.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 20 + Math.random() * 20,
        maxLife: 40,
        color: color,
        size: Math.random() * 3 + 1,
      });
    }
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Clear
    ctx.fillStyle = COLOR_BG;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Draw Grid (Retro effect)
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 1;
    for (let x = 0; x <= CANVAS_WIDTH; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= CANVAS_HEIGHT; y += 50) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(CANVAS_WIDTH, y);
      ctx.stroke();
    }

    // Draw Obstacles
    ctx.fillStyle = "#000";
    ctx.strokeStyle = COLOR_OBSTACLE;
    ctx.lineWidth = 2;
    obstaclesRef.current.forEach(obs => {
        ctx.shadowBlur = 10;
        ctx.shadowColor = COLOR_OBSTACLE;
        ctx.strokeRect(obs.x, obs.y, obs.w, obs.h);
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
        ctx.shadowBlur = 0;
    });

    // Draw Players
    playersRef.current.forEach((p) => {
      if (p.health <= 0) return;

      ctx.save();
      ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
      ctx.rotate(p.angle);
      
      // Glow
      ctx.shadowBlur = 20;
      ctx.shadowColor = p.color;
      ctx.fillStyle = p.color;
      
      // Player Shape (Arrow-ish box)
      ctx.beginPath();
      ctx.moveTo(-p.w/2, -p.h/2);
      ctx.lineTo(p.w/2, 0);
      ctx.lineTo(-p.w/2, p.h/2);
      ctx.lineTo(-p.w/4, 0);
      ctx.closePath();
      ctx.fill();

      ctx.restore();

      // Health Bar above player
      const barW = 40;
      const barH = 4;
      ctx.fillStyle = "#333";
      ctx.fillRect(p.x + p.w/2 - barW/2, p.y - 15, barW, barH);
      ctx.fillStyle = p.health > 2 ? "#0f0" : "#f00";
      ctx.fillRect(p.x + p.w/2 - barW/2, p.y - 15, barW * (p.health / MAX_HEALTH), barH);
    });

    // Draw Bullets
    bulletsRef.current.forEach((b) => {
      ctx.beginPath();
      ctx.arc(b.x, b.y, BULLET_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.shadowBlur = 10;
      ctx.shadowColor = b.color;
      ctx.fill();
      ctx.shadowBlur = 0;
    });

    // Draw Particles
    particlesRef.current.forEach((p) => {
      ctx.globalAlpha = p.life / p.maxLife;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1.0;
    });
  };

  return {
    players: playersRef.current, // Exposed for UI
  };
};

// --- Components ---

const MainMenu = ({ onStart }: { onStart: (mode: GameMode) => void }) => {
  return (
    <div className="flex flex-col items-center justify-center h-screen bg-neutral-950 text-white relative overflow-hidden">
      {/* Background Decor */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-slate-900 via-[#050505] to-black opacity-80"></div>
      <div className="absolute top-0 left-0 w-full h-full bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-5"></div>
      
      <div className="z-10 text-center space-y-12">
        <div className="space-y-4">
          <h1 className="text-8xl font-black title-font tracking-tighter neon-text-blue animate-pulse">
            NEON DUEL
          </h1>
          <p className="text-xl text-cyan-300 font-light tracking-[0.5em] uppercase opacity-80">
            Cyberpunk Arena Warfare
          </p>
        </div>

        <div className="flex flex-col gap-6 w-80 mx-auto">
          <button
            onClick={() => onStart("LOCAL_MULTI")}
            className="group relative px-8 py-4 bg-transparent overflow-hidden rounded-lg neon-box-blue transition-all duration-300 hover:bg-cyan-900/20"
          >
            <div className="absolute inset-0 w-0 bg-cyan-500 transition-all duration-[250ms] ease-out group-hover:w-full opacity-10"></div>
            <span className="relative text-xl font-bold text-cyan-400 group-hover:text-white transition-colors title-font">
              LOCAL 1v1
            </span>
            <div className="text-xs text-cyan-600 mt-1 font-mono">WASD vs ARROWS</div>
          </button>

          <button
            onClick={() => onStart("SINGLE")}
            className="group relative px-8 py-4 bg-transparent overflow-hidden rounded-lg neon-box-red transition-all duration-300 hover:bg-rose-900/20"
          >
             <div className="absolute inset-0 w-0 bg-rose-500 transition-all duration-[250ms] ease-out group-hover:w-full opacity-10"></div>
            <span className="relative text-xl font-bold text-rose-400 group-hover:text-white transition-colors title-font">
              VS CPU
            </span>
             <div className="text-xs text-rose-600 mt-1 font-mono">Practice Mode</div>
          </button>
        </div>

        <div className="mt-12 text-gray-500 text-sm font-mono">
          <p>Controls:</p>
          <div className="flex justify-center gap-12 mt-2">
            <div>
              <span className="text-cyan-400 font-bold">P1</span>: W A S D + SPACE
            </div>
            <div>
              <span className="text-rose-400 font-bold">P2</span>: ARROWS + ENTER
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const Game = ({ mode, onEnd }: { mode: GameMode; onEnd: (winner: 1 | 2) => void }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameOver, setGameOver] = useState(false);
  const [winner, setWinner] = useState<1 | 2 | null>(null);

  const handleGameOver = (winnerId: 1 | 2) => {
    if (gameOver) return;
    setGameOver(true);
    setWinner(winnerId);
    // Slight delay before showing screen
    setTimeout(() => {
        onEnd(winnerId);
    }, 1000);
  };

  useGameEngine(canvasRef, mode, handleGameOver);

  return (
    <div className="relative w-full h-screen bg-[#050505] flex items-center justify-center">
      {/* HUD */}
      <div className="absolute top-8 left-12 z-10 flex flex-col gap-1">
        <h3 className="text-2xl text-cyan-400 font-bold title-font">PLAYER 1</h3>
        <div className="text-xs text-cyan-700 font-mono">WASD TO MOVE / SPACE TO SHOOT</div>
      </div>

      <div className="absolute top-8 right-12 z-10 flex flex-col gap-1 items-end">
        <h3 className="text-2xl text-rose-500 font-bold title-font">
          {mode === 'SINGLE' ? 'CPU BOT' : 'PLAYER 2'}
        </h3>
        <div className="text-xs text-rose-800 font-mono">ARROWS TO MOVE / ENTER TO SHOOT</div>
      </div>

      <div className="relative neon-box-blue border-none shadow-[0_0_50px_-10px_rgba(0,0,0,0.5)]">
        <canvas
            ref={canvasRef}
            width={CANVAS_WIDTH}
            height={CANVAS_HEIGHT}
            className="bg-[#0a0a0a] rounded-sm shadow-2xl border border-gray-900"
            style={{ width: '90vw', maxWidth: '1200px', height: 'auto', aspectRatio: '3/2' }}
        />
        
        {/* Mobile Warning Overlay */}
        <div className="lg:hidden absolute inset-0 bg-black/90 flex items-center justify-center text-center p-8 z-50">
            <div>
                <h2 className="text-2xl text-red-500 mb-4 font-bold">Desktop Required</h2>
                <p className="text-gray-400">This game requires a physical keyboard to play.</p>
            </div>
        </div>
      </div>
    </div>
  );
};

const GameOverScreen = ({ winner, onRestart, onMenu }: { winner: 1 | 2; onRestart: () => void; onMenu: () => void }) => {
  const isP1 = winner === 1;
  return (
    <div className="flex flex-col items-center justify-center h-screen bg-black/95 text-white z-50 fixed inset-0">
      <h1 className={`text-9xl font-black title-font mb-4 ${isP1 ? 'neon-text-blue' : 'neon-text-red'}`}>
        {isP1 ? "BLUE WINS" : "RED WINS"}
      </h1>
      <p className="text-2xl text-gray-400 mb-12 font-mono tracking-widest">
        VICTORY SECURED
      </p>

      <div className="flex gap-6">
        <button
          onClick={onRestart}
          className="px-8 py-3 bg-white text-black font-bold font-mono text-xl hover:bg-gray-200 transition-colors rounded"
        >
          REMATCH
        </button>
        <button
          onClick={onMenu}
          className="px-8 py-3 border border-white/20 text-white font-mono text-xl hover:bg-white/10 transition-colors rounded"
        >
          MAIN MENU
        </button>
      </div>
    </div>
  );
};

// --- Main App ---

const App = () => {
  const [state, setState] = useState<GameState>("MENU");
  const [mode, setMode] = useState<GameMode>("LOCAL_MULTI");
  const [lastWinner, setLastWinner] = useState<1 | 2>(1);

  const startGame = (selectedMode: GameMode) => {
    setMode(selectedMode);
    setState("PLAYING");
  };

  const handleGameOver = (winner: 1 | 2) => {
    setLastWinner(winner);
    setState("GAME_OVER");
  };

  const handleRestart = () => {
    setState("PLAYING");
  };

  const handleBackToMenu = () => {
    setState("MENU");
  };

  return (
    <>
      {state === "MENU" && <MainMenu onStart={startGame} />}
      {state === "PLAYING" && <Game mode={mode} onEnd={handleGameOver} />}
      {state === "GAME_OVER" && (
        <GameOverScreen
          winner={lastWinner}
          onRestart={handleRestart}
          onMenu={handleBackToMenu}
        />
      )}
    </>
  );
};

const root = createRoot(document.getElementById("root")!);
root.render(<App />);
