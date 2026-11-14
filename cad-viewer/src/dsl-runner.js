/**
 * Lightweight async KinexBasic AST runner for the standalone 3D CAD Control Box.
 * Uses K'NEX Flow's existing KnexTextProgramming & KnexTextRuntime (read-only).
 */

const BREAK_SIGNAL = Symbol('break');
const CONTINUE_SIGNAL = Symbol('continue');
const RETURN_SIGNAL = Symbol('return');

function sleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class KinexDslRunner {
  constructor(hardwareHooks) {
    this.hw = hardwareHooks;
    this.abortController = null;
    this.running = false;
  }

  stop() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.running = false;
    this.hw.stopAllMotors();
  }

  async run(source) {
    const parser = window.KnexTextProgramming;
    const runtime = window.KnexTextRuntime;
    if (!parser || typeof parser.parse !== 'function') {
      throw new Error('KnexTextProgramming not loaded. Serve from repo root.');
    }

    this.stop();
    const ast = parser.parse(source);
    const body = Array.isArray(ast) ? ast : (ast?.body || []);
    const abortController = new AbortController();
    this.abortController = abortController;
    this.running = true;

    const vars = new Map();
    const procedures = new Map();
    const procList = Array.isArray(ast?.procedures)
      ? ast.procedures
      : body.filter((n) => n.type === 'procedure-definition');
    for (const proc of procList) {
      procedures.set(String(proc.name || '').toLowerCase(), proc.body || []);
    }

    const evalExpr = (expr, fallback = 0) => {
      if (typeof expr === 'number' && Number.isFinite(expr)) return expr;
      if (expr == null || expr === '') return fallback;
      if (runtime && typeof runtime.evaluateRuntimeExpression === 'function') {
        const val = runtime.evaluateRuntimeExpression(String(expr), vars);
        return val == null ? fallback : Number(val);
      }
      const n = Number(expr);
      return Number.isFinite(n) ? n : fallback;
    };

    const evalCond = (node) => {
      const readSensor = (port, kind) => (this.hw.getSensor ? this.hw.getSensor(port, kind) : 0);
      if (node.conditionExpression && runtime?.evaluateRuntimeCondition) {
        return runtime.evaluateRuntimeCondition(node.conditionExpression, vars, readSensor);
      }
      if (node.condition && runtime?.evaluateRuntimeCondition) {
        const c = node.condition;
        const expr = c.left != null ? `${c.left} ${c.operator || '=='} ${c.right}` : '1 == 1';
        return runtime.evaluateRuntimeCondition(expr, vars, readSensor);
      }
      if (node.type === 'runtime-if-distance') {
        const left = Number(readSensor(node.port ?? 2, 'distance'));
        const right = evalExpr(node.thresholdExpression ?? node.threshold ?? 0, 0);
        const op = node.operator || '<';
        return op === '==' ? left === right : op === '!=' ? left !== right : op === '<' ? left < right : op === '<=' ? left <= right : op === '>' ? left > right : left >= right;
      }
      if (node.type === 'runtime-if-light') {
        const left = Number(readSensor(node.port ?? 3, node.channel || 'light'));
        const right = evalExpr(node.thresholdExpression ?? node.threshold ?? 0, 0);
        const op = node.operator || '>';
        return op === '==' ? left === right : op === '!=' ? left !== right : op === '<' ? left < right : op === '<=' ? left <= right : op === '>' ? left > right : left >= right;
      }
      if (node.type === 'runtime-if-color') {
        const left = String(readSensor(node.port ?? 3, 'color')).toLowerCase();
        const right = String(node.color || '').toLowerCase();
        return node.operator === '!=' ? left !== right : left === right;
      }
      if (node.variable != null) {
        const left = vars.get(String(node.variable).toLowerCase()) ?? 0;
        const right = evalExpr(node.value ?? node.expression ?? 0, 0);
        const op = node.operator || '==';
        if (op === '==') return left === right;
        if (op === '!=') return left !== right;
        if (op === '<') return left < right;
        if (op === '<=') return left <= right;
        if (op === '>') return left > right;
        if (op === '>=') return left >= right;
      }
      return false;
    };

    const interpolateText = (text) => {
      return String(text || '').replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name) => {
        const v = vars.get(name.toLowerCase());
        return v === undefined ? '0' : String(v);
      });
    };

    const execBlock = async (stmts) => {
      for (const node of stmts || []) {
        if (abortController.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const res = await execNode(node);
        if (res === BREAK_SIGNAL || res === CONTINUE_SIGNAL || res === RETURN_SIGNAL) {
          return res;
        }
      }
      return null;
    };

    const execNode = async (node) => {
      switch (node.type) {
        case 'variable-set': {
          const val = evalExpr(node.expression, 0);
          vars.set(String(node.name).toLowerCase(), val);
          return null;
        }

        case 'motor': {
          const speed = Math.max(0, Math.min(100, evalExpr(node.speedExpression ?? node.speed, 50)));
          const d = String(node.direction || 'fwd').toLowerCase();
          const dir = (d === 'rev' || d === 'reverse') ? -1 : 1;
          this.hw.setMotor(node.motor, dir * speed);
          return null;
        }

        case 'motor-pair': {
          const s1 = Math.max(0, Math.min(100, evalExpr(node.leftSpeedExpression ?? node.leftSpeed, 50)));
          const d1Str = String(node.leftDirection || 'fwd').toLowerCase();
          const d1 = (d1Str === 'rev' || d1Str === 'reverse') ? -1 : 1;
          const s2 = Math.max(0, Math.min(100, evalExpr(node.rightSpeedExpression ?? node.rightSpeed, 50)));
          const d2Str = String(node.rightDirection || 'fwd').toLowerCase();
          const d2 = (d2Str === 'rev' || d2Str === 'reverse') ? -1 : 1;
          this.hw.setMotor(node.leftMotor, d1 * s1);
          this.hw.setMotor(node.rightMotor, d2 * s2);
          if (node.rotations != null || node.rotationsExpression != null) {
            const rots = Math.max(0, evalExpr(node.rotationsExpression ?? node.rotations, 1));
            const maxSpeed = Math.max(s1, s2, 10);
            const estSeconds = (rots * 60) / (maxSpeed * 1.2);
            await sleep(estSeconds * 1000, abortController.signal);
            this.hw.setMotor(node.leftMotor, 0);
            this.hw.setMotor(node.rightMotor, 0);
          }
          return null;
        }

        case 'rotations': {
          const speed = Math.max(10, Math.min(100, evalExpr(node.speedExpression ?? node.speed, 50)));
          const d = String(node.direction || 'fwd').toLowerCase();
          const dir = (d === 'rev' || d === 'reverse') ? -1 : 1;
          const rots = Math.max(0, evalExpr(node.rotationsExpression ?? node.rotations, 1));
          this.hw.setMotor(node.motor, dir * speed);
          const estSeconds = (rots * 60) / (speed * 1.2);
          await sleep(estSeconds * 1000, abortController.signal);
          this.hw.setMotor(node.motor, 0);
          return null;
        }

        case 'drive-distance': {
          const speed = Math.max(10, Math.min(100, evalExpr(node.speedExpression ?? node.speed, 40)));
          const rawDist = Math.max(0, evalExpr(node.distanceExpression ?? node.distance, 20));
          const unit = String(node.unit || 'cm').toLowerCase();
          const targetMm = unit === 'mm' ? rawDist : unit === 'inches' ? rawDist * 25.4 : rawDist * 10;
          const dir = String(node.direction || 'forward').toLowerCase() === 'reverse' ? -1 : 1;

          this.hw.setMotor('A', dir * speed);
          this.hw.setMotor('B', dir * speed);

          const startPose = this.hw.getPose?.();
          if (startPose) {
            const startDist = startPose.distance;
            const maxMs = Math.max(1500, (targetMm / 40) * 1000 + 2000);
            const t0 = performance.now();
            while (!abortController.signal.aborted && performance.now() - t0 < maxMs) {
              const p = this.hw.getPose?.();
              if (!p || p.distance - startDist >= targetMm) break;
              await sleep(20, abortController.signal);
            }
          } else {
            const estSec = targetMm / (speed * 2.2);
            await sleep(estSec * 1000, abortController.signal);
          }
          this.hw.setMotor('A', 0);
          this.hw.setMotor('B', 0);
          return null;
        }

        case 'turn-degrees': {
          const speed = Math.max(10, Math.min(100, evalExpr(node.speedExpression ?? node.speed, 35)));
          const deg = Math.max(0, evalExpr(node.degreesExpression ?? node.degrees, 90));
          const targetRad = (deg * Math.PI) / 180;
          const isLeft = String(node.direction || 'right').toLowerCase() === 'left';

          // Left turn: A reverse, B forward (or vice-versa depending on channel polarity)
          this.hw.setMotor('A', (isLeft ? -1 : 1) * speed);
          this.hw.setMotor('B', (isLeft ? 1 : -1) * speed);

          const startPose = this.hw.getPose?.();
          if (startPose) {
            let prevYaw = startPose.yaw;
            let turned = 0;
            const maxMs = Math.max(1500, (deg / 30) * 1000 + 2000);
            const t0 = performance.now();
            while (!abortController.signal.aborted && performance.now() - t0 < maxMs) {
              const p = this.hw.getPose?.();
              if (!p) break;
              let dy = p.yaw - prevYaw;
              if (dy > Math.PI) dy -= Math.PI * 2;
              if (dy < -Math.PI) dy += Math.PI * 2;
              turned += Math.abs(dy);
              prevYaw = p.yaw;
              if (turned >= targetRad) break;
              await sleep(20, abortController.signal);
            }
          } else {
            const estSec = (deg / 90) * (60 / Math.max(speed, 20));
            await sleep(estSec * 1000, abortController.signal);
          }
          this.hw.setMotor('A', 0);
          this.hw.setMotor('B', 0);
          return null;
        }

        case 'stop': {
          if (!node.motor || String(node.motor).toLowerCase() === 'all') {
            this.hw.stopAllMotors();
          } else {
            this.hw.setMotor(node.motor, 0);
          }
          return null;
        }

        case 'wait': {
          const sec = Math.max(0, evalExpr(node.secondsExpression ?? node.seconds, 0));
          await sleep(sec * 1000, abortController.signal);
          return null;
        }

        case 'repeat': {
          const times = Math.max(0, Math.floor(evalExpr(node.timesExpression ?? node.times, 1)));
          for (let i = 0; i < times; i++) {
            const res = await execBlock(node.body);
            if (res === BREAK_SIGNAL) break;
            if (res === RETURN_SIGNAL) return RETURN_SIGNAL;
          }
          return null;
        }

        case 'loop-forever': {
          while (!abortController.signal.aborted) {
            const res = await execBlock(node.body);
            if (res === BREAK_SIGNAL) break;
            if (res === RETURN_SIGNAL) return RETURN_SIGNAL;
            await sleep(16, abortController.signal);
          }
          return null;
        }

        case 'runtime-while': {
          const maxIter = node.maxIterations ? Number(node.maxIterations) : 10000;
          let count = 0;
          while (!abortController.signal.aborted && count < maxIter && evalCond(node)) {
            count++;
            const res = await execBlock(node.body);
            if (res === BREAK_SIGNAL) break;
            if (res === RETURN_SIGNAL) return RETURN_SIGNAL;
            await sleep(16, abortController.signal);
          }
          return null;
        }

        case 'runtime-if-boolean':
        case 'runtime-if-variable':
        case 'runtime-if-distance':
        case 'runtime-if-light':
        case 'runtime-if-color': {
          if (evalCond(node)) {
            return await execBlock(node.thenBody);
          }
          return await execBlock(node.elseBody);
        }

        case 'procedure-definition':
          return null;

        case 'procedure-call': {
          const procBody = procedures.get(String(node.name || '').toLowerCase());
          if (!procBody) {
            this.hw.log(`Unknown procedure: ${node.name}`, 'err');
            return null;
          }
          const times = Math.max(1, Math.floor(evalExpr(node.timesExpression ?? node.times, 1)));
          for (let i = 0; i < times; i++) {
            const res = await execBlock(procBody);
            if (res === RETURN_SIGNAL) break;
          }
          return null;
        }

        case 'loop-break':
          return BREAK_SIGNAL;
        case 'loop-continue':
          return CONTINUE_SIGNAL;
        case 'procedure-return':
          return RETURN_SIGNAL;

        case 'display-text':
          this.hw.setDisplayLine(node.line ?? 0, interpolateText(node.text));
          return null;

        case 'display-clear':
          this.hw.clearDisplay();
          return null;

        case 'output':
          this.hw.setOutputLed((node.output ?? 0) + 1, node.value);
          return null;

        default:
          this.hw.log(`Ignored unsupported statement "${node.type}" in 3D viewer.`, 'warn');
          return null;
      }
    };

    try {
      await execBlock(body);
      this.hw.log('Program finished.', 'ok');
    } catch (err) {
      if (err?.name === 'AbortError') {
        this.hw.log('Program stopped.', 'warn');
      } else {
        this.hw.log(`Runtime error: ${err.message}`, 'err');
        throw err;
      }
    } finally {
      this.running = false;
      if (this.abortController === abortController) {
        this.abortController = null;
      }
    }
  }
}
