// ---------- WebGL setup ----------

const canvas = document.getElementById("glcanvas");
const gl = canvas.getContext("webgl2");
if (!gl) alert("WebGL2 not supported");

function create_shader(type, id) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, document.getElementById(id).textContent.trim());
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
}

function create_program(vertexId, fragmentId) {
    const prog = gl.createProgram();
    gl.attachShader(prog, create_shader(gl.VERTEX_SHADER, vertexId));
    gl.attachShader(prog, create_shader(gl.FRAGMENT_SHADER, fragmentId));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(prog));
    }
    return prog;
}

function uniform_locations(prog, names) {
    return Object.fromEntries(names.map(name => [name, gl.getUniformLocation(prog, name)]));
}

const program = create_program("vertex-shader", "fragment-shader");
gl.useProgram(program);

// per-draw uniforms (set in Shape.draw)
const uniforms = {
    uMTM: gl.getUniformLocation(program, "uModelTransformationMatrix"),
    ...uniform_locations(program, ["uNormalMatrix", "uKa", "uKd", "uKs", "uAlpha", "uMaterialColor", "uBumpOn", "uTexOn", "uTexScale", "uEmissive", "uOpacity"]),
};

// per-frame uniforms
const global_uniforms = {
    uMVM: gl.getUniformLocation(program, "uModelViewMatrix"),
    uPM: gl.getUniformLocation(program, "uProjectionMatrix"),
    ...uniform_locations(program, ["uLightDir1", "uLightDir2", "uLightColor1", "uLightColor2", "uViewPos", "uBumpStrength", "uTex", "uFogColor", "uFogDensity"]),
};
gl.uniform1i(global_uniforms.uTex, 0);

// ---------- Post-processing (retro pixelation -> CRT) ----------

let crtEnabled = true;

function create_effect(fragmentId) {
    const prog = create_program("post-vertex-shader", fragmentId);
    return {
        program: prog,
        ...uniform_locations(prog, ["uScreen", "uTime", "uResolution", "uRainIntensity", "uSnowIntensity"]),
    };
}

const retroEffect = create_effect("retro-fragment-shader");
const crtEffect = create_effect("crt-fragment-shader");

function create_render_target(withDepth) {
    const target = {
        framebuffer: gl.createFramebuffer(),
        texture: gl.createTexture(),
        depth: withDepth ? gl.createRenderbuffer() : null,
    };

    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
    if (target.depth) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, target.depth);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return target;
}

function resize_render_target(target, width, height) {
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (target.depth) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
    }
}

const sceneTarget = create_render_target(true);
const effectTarget = create_render_target(false);

const quadVAO = gl.createVertexArray();
gl.bindVertexArray(quadVAO);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    // x, y, u, v
    -1, 1, 0, 1,
    -1, -1, 0, 0,
    1, -1, 1, 0,
    -1, 1, 0, 1,
    1, -1, 1, 0,
    1, 1, 1, 1
]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
gl.enableVertexAttribArray(1);
gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
gl.bindVertexArray(null);

function apply_effect(effect, sourceTexture, targetFramebuffer, time) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
    gl.disable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(effect.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
    gl.uniform1i(effect.uScreen, 0);
    gl.uniform1f(effect.uTime, time);
    gl.uniform2f(effect.uResolution, canvas.width, canvas.height);
    gl.uniform1f(effect.uRainIntensity, scene_builder.get_rain_intensity());
    gl.uniform1f(effect.uSnowIntensity, scene_builder.get_snow_intensity());

    gl.bindVertexArray(quadVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
}

function set_crt(enabled) {
    crtEnabled = enabled;
    document.getElementById("crtOverlay").classList.toggle("active", enabled);
    document.getElementById("gameWrapper").classList.toggle("crt-active", enabled);
}

// ---------- Canvas sizing ----------

let projection;

function resize() {
    canvas.width = Math.max(1, canvas.clientWidth);
    canvas.height = Math.max(1, canvas.clientHeight);
    gl.viewport(0, 0, canvas.width, canvas.height);
    projection = perspective(Math.PI / 4, canvas.width / canvas.height, 0.1, 200);
    resize_render_target(sceneTarget, canvas.width, canvas.height);
    resize_render_target(effectTarget, canvas.width, canvas.height);
}

resize();
addEventListener("resize", resize);

// ---------- Scene & camera ----------

const scene_builder = create_scene(gl, program);
const scene = scene_builder.state;

const camera = {
    pos: { x: 0, y: 10, z: -15 },
    lookAt: { x: 0, y: 5, z: 0 },
    offsetBehind: 18,
    offsetUp: 8,
    lookAhead: 12,
    zoomLevel: 1.0,
    targetZoom: 2.0,
    heading: 0,     // lags behind the taxi's heading
    height: 0,      // lags behind the taxi's altitude
};

addEventListener("wheel", (e) => {
    camera.targetZoom = Math.max(0.5, Math.min(2.0, camera.targetZoom + e.deltaY * 0.001));
});

// Chase camera behind the taxi, looking ahead along its heading. It eases toward the taxi's
// heading and altitude (dt = 0 snaps it there).
function update_camera(dt) {
    const { x, z } = taxiPhysics.position;
    const follow = dt > 0 ? 1 - Math.exp(-CAMERA_FOLLOW_RATE * dt) : 1;
    const turn = Math.atan2(Math.sin(taxiPhysics.heading - camera.heading), Math.cos(taxiPhysics.heading - camera.heading));
    camera.heading += turn * follow;
    camera.height += (taxiPhysics.position.y - camera.height) * (dt > 0 ? 1 - Math.exp(-6 * dt) : 1);

    const y = camera.height;
    const forwardX = Math.sin(camera.heading);
    const forwardZ = Math.cos(camera.heading);

    camera.zoomLevel += (camera.targetZoom - camera.zoomLevel) * 3.0 * dt;
    const distance = camera.offsetBehind * camera.zoomLevel;
    const height = camera.offsetUp * camera.zoomLevel;

    camera.pos.x = x - forwardX * distance;
    camera.pos.z = z - forwardZ * distance;
    camera.pos.y = y + height;

    camera.lookAt.x = x + forwardX * camera.lookAhead;
    camera.lookAt.z = z + forwardZ * camera.lookAhead;
    camera.lookAt.y = y;
}

// look-at matrix with world up = +y
function compute_view_matrix() {
    const eye = camera.pos;
    const target = camera.lookAt;

    let zx = eye.x - target.x;
    let zy = eye.y - target.y;
    let zz = eye.z - target.z;
    const zLen = Math.sqrt(zx * zx + zy * zy + zz * zz);
    if (zLen > 0.0001) { zx /= zLen; zy /= zLen; zz /= zLen; }

    // x = up × z, with up = (0, 1, 0)
    let xx = zz;
    let xy = 0;
    let xz = -zx;
    const xLen = Math.sqrt(xx * xx + xy * xy + xz * xz);
    if (xLen > 0.0001) { xx /= xLen; xy /= xLen; xz /= xLen; }

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    return new Float32Array([
        xx, yx, zx, 0,
        xy, yy, zy, 0,
        xz, yz, zz, 0,
        -(xx * eye.x + xy * eye.y + xz * eye.z),
        -(yx * eye.x + yy * eye.y + yz * eye.z),
        -(zx * eye.x + zy * eye.y + zz * eye.z),
        1
    ]);
}

function set_global_uniforms(view) {
    // lighting is computed in view space, so light directions are rotated by the view matrix
    const to_view = dir => multiplyMat4Vec(view, [...dir, 0]).slice(0, 3);
    const sky = scene_builder.get_weather_sky_color();

    gl.uniformMatrix4fv(global_uniforms.uPM, false, projection);
    gl.uniformMatrix4fv(global_uniforms.uMVM, false, view);
    gl.uniform3fv(global_uniforms.uLightDir1, to_view(scene.lights.dir1));
    gl.uniform3fv(global_uniforms.uLightDir2, to_view(scene.lights.dir2));
    gl.uniform3fv(global_uniforms.uLightColor1, scene.lights.color1);
    gl.uniform3fv(global_uniforms.uLightColor2, scene.lights.color2);
    gl.uniform3fv(global_uniforms.uViewPos, scene.viewDirection);
    gl.uniform1f(global_uniforms.uBumpStrength, scene.bumpStrength);
    gl.uniform3fv(global_uniforms.uFogColor, sky);
    gl.uniform1f(global_uniforms.uFogDensity, scene_builder.get_fog_density());
}

// ---------- Game state ----------

const MAX_LIVES = 5;
const MAX_FUEL = 100.0;
const FUEL_PER_SECOND = { thrust: 4.0, horizontal: 2.0, refuel: 33.0 };
const REFUEL_PRICE = 0.15;           // dollars per fuel unit (full tank = $15)
const LOW_FUEL = 25.0;               // warning threshold
const GLIDE_GRAVITY_SCALE = 0.4;     // with an empty tank the taxi glides down...
const GLIDE_MAX_DESCENT = 3.5;       // ...settling at this speed (a GOOD landing)
const OUT_OF_FUEL_DELAY = 2.0;       // seconds stranded on the ground before losing a life

// fare = BASE + PER_UNIT x trip length; no decay for a grace period, then it shrinks to a floor
const FARE_BASE = 10.0;
const FARE_PER_UNIT = 0.6;
const FARE_GRACE_BASE = 5.0;         // seconds, plus trip length / FARE_GRACE_SPEED
const FARE_GRACE_SPEED = 6.0;
const FARE_FLOOR = 0.25;             // fraction of the starting fare
const FARE_DECAY_PER_SECOND = 1.0;
const WALL_CRASH_SPEED = 8.0;        // hitting a wall at least this fast (along x or z) is a crash
const CAMERA_FOLLOW_RATE = 4.0;      // how quickly the camera swings round behind the taxi (1/s)
const HIGH_SCORE_KEY = "spaceTaxi.highScore";

// Per-level tuning; everything gets a little harder each level.
function difficulty(level) {
    const n = level - 1;
    return {
        gravityScale: Math.min(1.4, 1 + 0.04 * n),
        windScale: 1 + 0.1 * n,
        patience: Math.max(15, 45 - 2 * n),          // seconds a passenger waits for pickup
        fareDecay: FARE_DECAY_PER_SECOND * (1 + 0.1 * n),
        moverScale: Math.min(2, 1 + 0.1 * n),        // moving platforms: bigger, faster swings
    };
}
let levelRules = difficulty(1);

function load_high_score() {
    try {
        return parseFloat(localStorage.getItem(HIGH_SCORE_KEY)) || 0;
    } catch {
        return 0;  // storage unavailable (e.g. privacy mode)
    }
}

function save_high_score(value) {
    try {
        localStorage.setItem(HIGH_SCORE_KEY, String(value));
    } catch {
        // ignore
    }
}
const LEVEL_TRANSITION_MS = 1500;

const taxiPhysics = {
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    heading: 0,           // radians
    turnSpeed: 1.5,       // radians / s
    thrustPower: 18.0,
    moveAccel: 12.0,
    gravity: 9.8,
    maxVelocityY: 12.0,
    maxVelocityXZ: 18.0,
    onGround: false,
    groundNode: null,     // what the taxi is standing on (moving platforms carry it)
    airDrag: 0.99,
    groundDrag: 0.9,
};

function new_game_state() {
    return {
        lives: MAX_LIVES,
        fuel: MAX_FUEL,
        money: 0.0,
        isRefueling: false,
        strandedTime: 0,
        isGameOver: false,
        inLevelTransition: false,
        started: false,
        paused: false,
        waitingFor: null,        // pickup pad whose passenger is currently waiting
        patienceLeft: 0,
        passengersSeen: 0,
        passenger: {
            hasPassenger: false,
            dropoffPlatform: null,
            currentFare: 0,
            startFare: 0,
            graceLeft: 0,
        },
        deliverCount: 0,
        deliverThreshold: 2,
        currentLevel: 1,
    };
}

let gameState = new_game_state();
let levelTransitionTimer = null;

// a landing gets the first grade whose minimum impact speed it reaches
const LANDING_GRADES = {
    crash:   { minSpeed: 12.0, multiplier: 0.0, label: "CRASH",   color: "#ff3333" },
    rough:   { minSpeed: 8.0,  multiplier: 0.5, label: "ROUGH",   color: "#ff9900" },
    ok:      { minSpeed: 5.0,  multiplier: 1.0, label: "OK",      color: "#ffff00" },
    good:    { minSpeed: 3.0,  multiplier: 1.5, label: "GOOD",    color: "#aaff00" },
    perfect: { minSpeed: 0.0,  multiplier: 2.0, label: "PERFECT", color: "#00ff66" },
};

function grade_landing(speed) {
    return Object.values(LANDING_GRADES).find(grade => speed >= grade.minSpeed);
}

// ---------- HUD & overlays ----------

const hud = {
    money: document.getElementById("moneyDisplay"),
    descent: document.getElementById("descentDisplay"),
    fuelGauge: document.querySelector(".fuel-bar-container"),
    fuelWarning: document.getElementById("fuelWarning"),
    weatherName: document.getElementById("weatherName"),
    windArrow: document.getElementById("windArrow"),
    fareBonus: document.getElementById("fareBonus"),
    gradeText: document.getElementById("gradeText"),
    fuelBar: document.getElementById("fuelBar"),
    tripTimer: document.getElementById("tripTimer"),
    lifeIcons: document.querySelectorAll(".life-icon"),
};

// last value written to each HUD field; the DOM is only touched when something changes
const hudShown = {};

function show(key, value, apply) {
    if (hudShown[key] !== value) {
        hudShown[key] = value;
        apply(value);
    }
}

function update_ui() {
    const v = taxiPhysics.velocity;
    show("money", gameState.money.toFixed(2), text => hud.money.textContent = text);
    // vertical speed: ▼ falling (colored by the landing grade it would earn), ▲ rising
    const falling = v.y < -0.05;
    const verticalText = `${falling ? "▼" : v.y > 0.05 ? "▲" : ""}${Math.abs(v.y).toFixed(1)}`;
    show("vertical", verticalText, text => {
        hud.descent.textContent = text;
        hud.descent.style.color = falling ? grade_landing(-v.y).color : "#fff";
    });

    show("fuel", Math.max(0, (gameState.fuel / MAX_FUEL) * 100).toFixed(1), pct => hud.fuelBar.style.width = `${pct}%`);
    const low = gameState.fuel < LOW_FUEL;
    const broke = gameState.isRefueling && gameState.money <= 0 && gameState.fuel < MAX_FUEL;
    const fuelState = broke ? "broke" : gameState.isRefueling ? "refueling" : low ? "low" : "normal";
    show("fuelState", fuelState, state => {
        hud.fuelBar.style.background = {
            refueling: "linear-gradient(90deg, #00aaff, #00ffff)",
            low: "linear-gradient(90deg, #ff0000, #ff4400)",
            broke: "linear-gradient(90deg, #ff0000, #ff4400)",
            normal: "linear-gradient(90deg, #ff6600, #ffcc00)",
        }[state];
        hud.fuelGauge.classList.toggle("low", state === "low" || state === "broke");
        hud.fuelWarning.textContent = state === "broke" ? "NO CASH" : "LOW FUEL";
        hud.fuelWarning.classList.toggle("hidden", state !== "low" && state !== "broke");
    });

    show("lives", gameState.lives, lives =>
        hud.lifeIcons.forEach((icon, i) => icon.classList.toggle("lost", i >= lives)));

    // weather chip: name, wind arrow (relative to the camera view), fog fare bonus
    const weather = scene.weather;
    show("weather", weather.current, () => {
        hud.weatherName.textContent = weather.config.name.toUpperCase();
        const bonus = scene_builder.get_fare_bonus();
        hud.fareBonus.textContent = `×${bonus} FARES`;
        hud.fareBonus.classList.toggle("hidden", bonus === 1);
    });
    const [windX, windZ] = scene_builder.get_wind(physicsTime);
    const windStrength = Math.hypot(windX, windZ);
    hud.windArrow.classList.toggle("hidden", windStrength === 0);
    if (windStrength > 0) {
        const v = compute_view_matrix();
        const right = windX * v[0] + windZ * v[8];        // view-space x: screen right
        const away = -(windX * v[2] + windZ * v[10]);     // -view-space z: into the screen
        const angle = Math.atan2(-away, right);
        hud.windArrow.style.transform = `rotate(${angle.toFixed(2)}rad) scale(${(0.7 + windStrength / 8).toFixed(2)})`;
    }

    // fare: white while the grace period lasts, then green -> yellow -> orange as it shrinks
    const passenger = gameState.passenger;
    const waiting = !passenger.hasPassenger && gameState.waitingFor;
    const fareText = passenger.hasPassenger ? `$${passenger.currentFare.toFixed(2)}`
        : waiting ? `WAIT ${Math.ceil(gameState.patienceLeft)}s` : "--";
    const fraction = passenger.hasPassenger ? passenger.currentFare / passenger.startFare : 0;
    const fareColor = waiting ? (gameState.patienceLeft < 10 ? "#ff6600" : "#ffffff")
        : !passenger.hasPassenger ? "#888"
        : passenger.graceLeft > 0 ? "#ffffff"
        : fraction > 0.66 ? "#00ff00" : fraction > 0.4 ? "#ffff00" : "#ff6600";
    show("fare", fareText + fareColor, () => {
        hud.tripTimer.textContent = fareText;
        hud.tripTimer.style.color = fareColor;
    });
}

// show the given overlay elements, restarting their CSS animations
function play_overlay(ids, hideAfterMs = 0) {
    const elements = ids.map(id => document.getElementById(id));
    for (const el of elements) {
        el.classList.remove("hidden");
        el.style.animation = "none";
        void el.offsetHeight;
        el.style.animation = "";
    }
    if (hideAfterMs) {
        setTimeout(() => elements.forEach(el => el.classList.add("hidden")), hideAfterMs);
    }
}

function hide_overlay(ids) {
    ids.forEach(id => document.getElementById(id).classList.add("hidden"));
}

// ---------- Game flow ----------

function place_taxi_at_spawn() {
    const spawn = scene.level.spawn_position;
    Object.assign(taxiPhysics.position, { x: spawn.x, y: spawn.y, z: spawn.z });
    Object.assign(taxiPhysics.velocity, { x: 0, y: 0, z: 0 });
    taxiPhysics.heading = 0;
    taxiPhysics.onGround = false;
    taxiPhysics.groundNode = null;
    gameState.strandedTime = 0;
    place_taxi(spawn.x, spawn.y, spawn.z);
    update_camera(0);
}

function clear_passenger() {
    gameState.passenger.hasPassenger = false;
    gameState.passenger.dropoffPlatform = null;
    gameState.passenger.currentFare = 0;
    gameState.passenger.startFare = 0;
    gameState.passenger.graceLeft = 0;
}

// Crashes, falls and the R key all cost a life, respawn the taxi and lose any passenger.
function lose_life(crashed) {
    gameState.lives--;
    if (crashed) play_overlay(["crashOverlay", "crashText"], 1200);

    if (gameState.lives <= 0) {
        trigger_game_over();
        return;
    }

    gameState.fuel = MAX_FUEL;
    if (gameState.passenger.hasPassenger) {
        clear_passenger();
        scene_builder.setup_next_passenger();
    }
    place_taxi_at_spawn();
}

function trigger_game_over() {
    gameState.isGameOver = true;
    Object.assign(taxiPhysics.velocity, { x: 0, y: 0, z: 0 });
    for (const action in inputKeys) inputKeys[action] = false;

    const best = load_high_score();
    const isNewBest = gameState.money > best;
    if (isNewBest) save_high_score(gameState.money);
    document.getElementById("finalScore").textContent =
        `SCORE $${gameState.money.toFixed(2)}   BEST $${Math.max(best, gameState.money).toFixed(2)}`;
    document.getElementById("newHighScore").classList.toggle("hidden", !isNewBest);

    play_overlay(["gameOverOverlay", "gameOverText", "gameOverPanel"]);
    pointerEl.root.classList.add("hidden");
}

function restart_game() {
    gameState = new_game_state();
    gameState.started = true;
    startTime = performance.now();
    hide_overlay(["gameOverOverlay", "gameOverText", "gameOverPanel"]);
    generate_new_level();
}

function show_start_screen() {
    document.getElementById("startBest").textContent = `BEST $${load_high_score().toFixed(2)}`;
    document.getElementById("startScreen").classList.remove("hidden");
}

function start_game() {
    gameState.started = true;
    document.getElementById("startScreen").classList.add("hidden");
}

function set_paused(paused) {
    gameState.paused = paused;
    document.getElementById("pauseText").classList.toggle("hidden", !paused);
}

// A waiting passenger gives up after levelRules.patience seconds; a new one appears elsewhere.
function update_patience(dt) {
    const pickup = scene.level.currentPickupPlatform;
    if (gameState.passenger.hasPassenger || !pickup) {
        gameState.waitingFor = null;
        return;
    }
    if (gameState.waitingFor !== pickup) {
        gameState.waitingFor = pickup;
        gameState.patienceLeft = levelRules.patience;
        gameState.passengersSeen++;
        scene.passengerFigure.body.material =
            passenger_shirt_materials[gameState.passengersSeen % passenger_shirt_materials.length];
        return;
    }
    gameState.patienceLeft -= dt;
    if (gameState.patienceLeft <= 0) {
        show_grade("PASSENGER GAVE UP", "#bbbbbb");
        scene_builder.setup_next_passenger(pickup);
        gameState.waitingFor = null;
    }
}

// pick up or drop off when the taxi is on a goal platform
function show_grade(text, color) {
    hud.gradeText.textContent = text;
    hud.gradeText.style.color = color;
    play_overlay(["gradeText"], 1600);
}

function serve_platform(platform, grade) {
    if (!platform) return;

    const passenger = gameState.passenger;
    if (!passenger.hasPassenger && platform.isPickupPlatform) {
        pickup_passenger(platform);
        if (passenger.hasPassenger) show_grade(grade.label, grade.color);
    } else if (passenger.hasPassenger && platform === passenger.dropoffPlatform) {
        departingPassenger = { pad: platform, since: scene.time };
        const earned = deliver_passenger(grade);
        show_grade(`${grade.label} ×${grade.multiplier}  +$${earned.toFixed(2)}`, grade.color);
    }
}

function pickup_passenger(platform) {
    const dropoff = scene_builder.assign_dropoff(platform);
    if (!dropoff) return;

    const trip = vec3Magnitude([0, 1, 2].map(i => dropoff.center[i] - platform.center[i]));
    const passenger = gameState.passenger;
    passenger.hasPassenger = true;
    passenger.dropoffPlatform = dropoff;
    passenger.startFare = (FARE_BASE + FARE_PER_UNIT * trip) * scene_builder.get_fare_bonus();
    passenger.currentFare = passenger.startFare;
    passenger.graceLeft = FARE_GRACE_BASE + trip / FARE_GRACE_SPEED;
}

function update_fare(dt) {
    const passenger = gameState.passenger;
    if (!passenger.hasPassenger) return;
    if (passenger.graceLeft > 0) {
        passenger.graceLeft = Math.max(0, passenger.graceLeft - dt);
        return;
    }
    passenger.currentFare = Math.max(passenger.startFare * FARE_FLOOR, passenger.currentFare - levelRules.fareDecay * dt);
}

// returns the amount earned
function deliver_passenger(grade) {
    const earned = gameState.passenger.currentFare * grade.multiplier;
    gameState.money += earned;
    gameState.deliverCount++;
    clear_passenger();

    if (gameState.deliverCount >= gameState.deliverThreshold) {
        go_to_next_level();
    } else {
        scene_builder.setup_next_passenger();
    }
    return earned;
}

function generate_new_level() {
    clearTimeout(levelTransitionTimer);
    levelTransitionTimer = null;
    gameState.inLevelTransition = false;
    gameState.waitingFor = null;

    levelRules = difficulty(gameState.currentLevel);
    scene_builder.regenerate_level(levelRules);
    scene_builder.update_movers(physicsTime);
    clear_passenger();
    gameState.fuel = MAX_FUEL;
    place_taxi_at_spawn();
    update_camera(0);
}

function go_to_next_level() {
    gameState.deliverCount = 0;

    if (gameState.currentLevel % 2 === 0 && gameState.currentLevel !== 2) {
        gameState.deliverThreshold += 1;
    }

    const bonusLife = gameState.lives < MAX_LIVES && gameState.currentLevel % 5 === 0;
    if (bonusLife) gameState.lives++;

    gameState.currentLevel++;

    document.getElementById("levelText").textContent = `LEVEL ${gameState.currentLevel}`;
    document.getElementById("levelSubtext").textContent = bonusLife ? "+1 LIFE" : "FUEL RESTORED";
    play_overlay(["levelOverlay", "levelText", "levelSubtext"], 2000);

    // the taxi is frozen until the next level loads
    Object.assign(taxiPhysics.velocity, { x: 0, y: 0, z: 0 });
    gameState.inLevelTransition = true;
    levelTransitionTimer = setTimeout(generate_new_level, LEVEL_TRANSITION_MS);
}

// ---------- Input ----------

const inputKeys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    strafeLeft: false,
    strafeRight: false,
    thrust: false,
};

const KEY_ACTIONS = {
    ArrowUp: "forward", w: "forward", W: "forward",
    ArrowDown: "backward", s: "backward", S: "backward",
    ArrowLeft: "left", a: "left", A: "left",
    ArrowRight: "right", d: "right", D: "right",
    q: "strafeLeft", Q: "strafeLeft",
    e: "strafeRight", E: "strafeRight",
    " ": "thrust", Shift: "thrust",
};

document.addEventListener("keydown", (e) => {
    const action = KEY_ACTIONS[e.key];
    if (action) {
        inputKeys[action] = true;
        if (action === "thrust") e.preventDefault();
    }

    switch (e.key) {
        case "r": case "R":
            if (playing() && !gameState.inLevelTransition) lose_life(false);
            break;
        case "n": case "N":
            if (playing()) generate_new_level();
            break;
        case "p": case "P":
            if (gameState.started && !gameState.isGameOver) set_paused(!gameState.paused);
            break;
        case "c": case "C":
            set_crt(!crtEnabled);
            break;
        case "t": case "T":
            scene_builder.set_random_weather();
            break;
        case "Enter":
            if (!gameState.started) start_game();
            else if (gameState.isGameOver) restart_game();
            break;
    }
});

document.addEventListener("keyup", (e) => {
    const action = KEY_ACTIONS[e.key];
    if (action) inputKeys[action] = false;
});

// keys released while the window is unfocused never send keyup; also pause the game
addEventListener("blur", () => {
    for (const action in inputKeys) inputKeys[action] = false;
    if (playing()) set_paused(true);
});

function playing() {
    return gameState.started && !gameState.paused && !gameState.isGameOver;
}

// ---------- Physics ----------

const LAND_TOLERANCE = 0.4;  // the taxi lands on a surface if it was no more than this below its top last step
const CONTACT_EPS = 0.05;    // overlapping a surface's top by less than this is resting contact, not a wall

function consume_fuel(dt) {
    let fuelUsed = 0;
    if (inputKeys.thrust) fuelUsed += FUEL_PER_SECOND.thrust * dt;
    if (inputKeys.forward || inputKeys.backward || inputKeys.strafeLeft || inputKeys.strafeRight) {
        fuelUsed += FUEL_PER_SECOND.horizontal * dt;
    }
    gameState.fuel = Math.max(0, gameState.fuel - fuelUsed);
}

function set_taxi_transform(x, y, z) {
    const translation = mat4Translate(mat4Identity(), [x, y, z]);
    const rotation = mat4RotateY(mat4Identity(), taxiPhysics.heading + Math.PI / 2);
    scene.taxi.local = multiplyMat4(translation, rotation);
}

// move the taxi and refresh its world transform / bounding box (only the taxi moves)
function place_taxi(x, y, z) {
    set_taxi_transform(x, y, z);
    walk_update(scene.taxi, scene.root.world);
}

function taxi_bottom() {
    const b = scene.taxi.world_bounding;
    return b.center[1] - b.halfsize[1];
}

function taxi_hits() {
    return check_taxi_collisions(scene.taxi, scene.level.colliders);
}

// hits that rise above the bottom of the taxi, i.e. not just the surface it rests on
function wall_hits(bottom = taxi_bottom()) {
    return taxi_hits().filter(hit => hit.max[1] - bottom > CONTACT_EPS);
}

// refuel pads sell fuel at REFUEL_PRICE; nothing flows once the money runs out
function buy_fuel(dt) {
    const wanted = Math.min(FUEL_PER_SECOND.refuel * dt, MAX_FUEL - gameState.fuel);
    const affordable = gameState.money / REFUEL_PRICE;
    const amount = Math.max(0, Math.min(wanted, affordable));
    gameState.fuel += amount;
    gameState.money = Math.max(0, gameState.money - amount * REFUEL_PRICE);
}

function set_flame(node, on, scale) {
    node.dynamic = mat4Scale(mat4Identity(), scale.map(s => on ? s : 0));
}

// Moves the taxi one axis at a time (y, then x, then z), resolving collisions after each step.
function update_taxi(dt) {
    const { position, velocity } = taxiPhysics;

    consume_fuel(dt);
    const hasFuel = gameState.fuel > 0;

    const currentX = position.x;
    const currentY = position.y;
    const currentZ = position.z;

    // turning; undone if it would swing the taxi into something
    const oldHeading = taxiPhysics.heading;
    if (inputKeys.left) taxiPhysics.heading += taxiPhysics.turnSpeed * dt;
    if (inputKeys.right) taxiPhysics.heading -= taxiPhysics.turnSpeed * dt;
    while (taxiPhysics.heading > Math.PI) taxiPhysics.heading -= 2 * Math.PI;
    while (taxiPhysics.heading < -Math.PI) taxiPhysics.heading += 2 * Math.PI;
    if (taxiPhysics.heading !== oldHeading) {
        place_taxi(currentX, currentY, currentZ);
        if (wall_hits().length > 0) taxiPhysics.heading = oldHeading;
    }

    // forward = (sin h, cos h); right (as seen from the chase camera) = (-cos h, sin h)
    const forwardX = Math.sin(taxiPhysics.heading);
    const forwardZ = Math.cos(taxiPhysics.heading);
    const moveInput = (inputKeys.forward ? 1 : 0) - (inputKeys.backward ? 1 : 0);
    const strafeInput = (inputKeys.strafeRight ? 1 : 0) - (inputKeys.strafeLeft ? 1 : 0);

    let accelX = 0;
    let accelZ = 0;
    if ((moveInput !== 0 || strafeInput !== 0) && hasFuel) {
        let dirX = forwardX * moveInput - forwardZ * strafeInput;
        let dirZ = forwardZ * moveInput + forwardX * strafeInput;
        const len = Math.hypot(dirX, dirZ);  // diagonal moves aren't faster
        accelX = (dirX / len) * taxiPhysics.moveAccel;
        accelZ = (dirZ / len) * taxiPhysics.moveAccel;
    }
    // empty tank: weaker pull plus air drag sized so the glide settles at exactly GLIDE_MAX_DESCENT
    const gravity = taxiPhysics.gravity * levelRules.gravityScale;
    const glideGravity = gravity * GLIDE_GRAVITY_SCALE;
    const accelY = !hasFuel ? -glideGravity - (glideGravity / GLIDE_MAX_DESCENT) * velocity.y
        : inputKeys.thrust ? taxiPhysics.thrustPower - gravity
        : -gravity;

    velocity.x += accelX * dt;
    velocity.y += accelY * dt;
    velocity.z += accelZ * dt;

    // wind only pushes the taxi while it's in the air
    if (!taxiPhysics.onGround) {
        const [windX, windZ] = scene_builder.get_wind(physicsTime).map(w => w * levelRules.windScale);
        velocity.x += windX * dt;
        velocity.z += windZ * dt;
    }


    // drag constants are tuned per 1/60 s; scale them to the step length
    const groundDrag = scene_builder.get_ground_drag() ?? taxiPhysics.groundDrag;  // snow is slippery
    const drag = Math.pow(taxiPhysics.onGround ? groundDrag : taxiPhysics.airDrag, dt * 60);
    velocity.x *= drag;
    velocity.z *= drag;

    const horizSpeed = Math.sqrt(velocity.x ** 2 + velocity.z ** 2);
    if (horizSpeed > taxiPhysics.maxVelocityXZ) {
        const scale = taxiPhysics.maxVelocityXZ / horizSpeed;
        velocity.x *= scale;
        velocity.z *= scale;
    }
    if (velocity.y > taxiPhysics.maxVelocityY) velocity.y = taxiPhysics.maxVelocityY;

    // vertical
    const wasOnGround = taxiPhysics.onGround;
    const impactSpeed = Math.max(-velocity.y, 0);
    taxiPhysics.onGround = false;
    gameState.isRefueling = false;
    let landedOn = null;

    let newY = currentY + velocity.y * dt;
    place_taxi(currentX, newY, currentZ);
    const prevBottom = taxi_bottom() - (newY - currentY);

    if (velocity.y > 0) {
        // bumped into something overhead
        if (wall_hits(prevBottom).length > 0) {
            newY = currentY;
            velocity.y = 0;
        }
    } else {
        // land on the highest surface whose top the taxi was above (even if it moved far this step)
        const surfaces = taxi_hits().filter(hit => prevBottom >= hit.max[1] - LAND_TOLERANCE);
        if (surfaces.length > 0) {
            const surface = surfaces.reduce((a, b) => (b.max[1] > a.max[1] ? b : a));
            newY += surface.max[1] - taxi_bottom();
            velocity.y = 0;
            taxiPhysics.onGround = true;
            landedOn = surface.node;
            gameState.isRefueling = !!landedOn.isRefuelStation;
        }
    }

    taxiPhysics.groundNode = taxiPhysics.onGround ? landedOn : null;

    if (taxiPhysics.onGround) {
        if (!wasOnGround) {
            const grade = grade_landing(impactSpeed);
            if (grade === LANDING_GRADES.crash) {
                lose_life(true);
                return;
            }
            serve_platform(landedOn, grade);
        } else {
            serve_platform(landedOn, LANDING_GRADES.good);
        }
    }

    // horizontal: cancel movement along an axis that runs into a wall (a hard hit is a crash)
    let newX = currentX + velocity.x * dt;
    place_taxi(newX, newY, currentZ);
    if (wall_hits().length > 0) {
        if (Math.abs(velocity.x) >= WALL_CRASH_SPEED) {
            lose_life(true);
            return;
        }
        newX = currentX;
        velocity.x = 0;
    }

    let newZ = currentZ + velocity.z * dt;
    place_taxi(newX, newY, newZ);
    if (wall_hits().length > 0) {
        if (Math.abs(velocity.z) >= WALL_CRASH_SPEED) {
            lose_life(true);
            return;
        }
        newZ = currentZ;
        velocity.z = 0;
    }

    Object.assign(position, { x: newX, y: newY, z: newZ });
    set_taxi_transform(newX, newY, newZ);

    if (gameState.isRefueling) buy_fuel(dt);

    // stuck on the ground with an empty tank and no way to refill it
    const canRefuelHere = gameState.isRefueling && gameState.money > 0;
    if (taxiPhysics.onGround && gameState.fuel <= 0 && !canRefuelHere) {
        gameState.strandedTime += dt;
        if (gameState.strandedTime >= OUT_OF_FUEL_DELAY) {
            play_overlay(["outOfFuelText"], 1200);
            lose_life(false);
            return;
        }
    } else {
        gameState.strandedTime = 0;
    }

    set_flame(scene.taxi.thrustFlame1, inputKeys.forward && hasFuel, [0.3, 0.3, 0.5]);
    set_flame(scene.taxi.thrustFlame2, inputKeys.forward && hasFuel, [0.3, 0.3, 0.5]);
    // side jets: leftFlame sits on the taxi's right side, rightFlame on its left side
    set_flame(scene.taxi.leftFlame, (inputKeys.left || inputKeys.strafeLeft) && hasFuel, [0.3, 0.4, 1.0]);
    set_flame(scene.taxi.rightFlame, (inputKeys.right || inputKeys.strafeRight) && hasFuel, [0.3, 0.4, 1.0]);
}

// ---------- Landing aids: drop shadow & target pad glow ----------

const SHADOW_FADE_HEIGHT = 30;  // shadow is faintest this far above the surface

// Places the shadow on the surface under the taxi; returns that surface ({ node, top }) or null.
function update_shadow() {
    const shadow = scene.shadow;
    const { x, z } = taxiPhysics.position;
    const surface = surface_below(scene.level.colliders, x, z, taxi_bottom() + CONTACT_EPS);

    shadow.visible = !!surface;
    if (!surface) return null;

    const height = Math.max(0, taxi_bottom() - surface.top);
    const nearness = Math.max(0.15, 1 - height / SHADOW_FADE_HEIGHT);
    shadow.opacity = 0.6 * nearness;

    const size = 0.75 + 0.25 * nearness;  // a little smaller when high up
    const placement = mat4Translate(mat4Identity(), [x, surface.top + 0.02, z]);
    shadow.local = mat4RotateY(placement, taxiPhysics.heading + Math.PI / 2);
    shadow.dynamic = mat4Scale(mat4Identity(), [1.1 * size, 0.01, 0.6 * size]);
    walk_update(shadow, mat4Identity());
    return surface;
}

// the pad the player should fly to next (pickup, or the passenger's destination)
function current_target() {
    const passenger = gameState.passenger;
    return passenger.hasPassenger ? passenger.dropoffPlatform : scene.level.currentPickupPlatform;
}

const PAD_GLOW = {
    pickup: [0.1, 0.7, 0.25],   // matches the green arrow
    dropoff: [0.8, 0.6, 0.0],   // matches the yellow arrow
};
let glowingPad = null;

// Pulses the current goal pad; brighter while the taxi is right above it.
function update_pad_glow(time, surfaceBelow) {
    const passenger = gameState.passenger;
    const target = current_target();

    if (glowingPad && glowingPad !== target) glowingPad.emissive = undefined;
    glowingPad = target;
    if (!target) return;

    const over = surfaceBelow && surfaceBelow.node === target;
    const pulse = 0.5 + 0.5 * Math.sin(time * (over ? 8 : 4));
    const strength = over ? 0.35 + 0.3 * pulse : 0.12 + 0.12 * pulse;
    const color = passenger.hasPassenger ? PAD_GLOW.dropoff : PAD_GLOW.pickup;
    target.emissive = color.map(c => c * strength);
}

// ---------- Passenger figure ----------

const PASSENGER_EXIT_TIME = 1.5;  // seconds a delivered passenger stays visible, walking off the pad
let departingPassenger = null;    // { pad, since }

// Stands the figure near a corner of the pickup pad, or walks a delivered passenger off the drop-off pad.
function update_passenger_figure(time) {
    const figure = scene.passengerFigure;
    let pad = null;
    let walk = 0;

    if (departingPassenger && time - departingPassenger.since < PASSENGER_EXIT_TIME &&
        scene.level.platforms.includes(departingPassenger.pad)) {
        pad = departingPassenger.pad;
        walk = (time - departingPassenger.since) / PASSENGER_EXIT_TIME;
    } else if (!gameState.passenger.hasPassenger) {
        pad = scene.level.currentPickupPlatform;
    }

    figure.hidden = !pad;
    if (!pad) return;

    const { center, axes, halfsize } = pad.world_bounding;
    const k = 0.6 + 0.35 * walk;  // toward the corner, then off toward the edge
    const position = [0, 1, 2].map(i => center[i] + axes[0][i] * halfsize[0] * k + axes[2][i] * halfsize[2] * k);
    position[1] = center[1] + halfsize[1];
    figure.local = placement_matrix(position, [0, Math.atan2(axes[0][0], axes[0][2]), 0]);
    walk_update(figure, mat4Identity());
}

// ---------- Target pointer ----------

const POINTER_MARGIN = 40;      // px from the screen edge when pinned
const HUD_BAR_HEIGHT = 60;      // keep the pinned arrow above the bottom HUD bar

// Where to show the pointer for the current target, in canvas pixels:
//   { mode: "onscreen", x, y, distance }      label floating above the pad
//   { mode: "edge", x, y, angle, distance }   arrow pinned to the screen edge, angle in radians (0 = right, +y down)
function compute_target_pointer(view) {
    const target = current_target();
    if (!target) return null;

    const point = [target.center[0], target.center[1] + target.halfSize[1], target.center[2], 1];
    const clip = multiplyMat4Vec(projection, multiplyMat4Vec(view, point));
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const p = taxiPhysics.position;
    const distance = Math.hypot(point[0] - p.x, point[1] - p.y, point[2] - p.z);

    if (clip[3] > 0) {
        const nx = clip[0] / clip[3];
        const ny = clip[1] / clip[3];
        const x = (nx * 0.5 + 0.5) * W;
        const y = (0.5 - ny * 0.5) * H;
        if (x >= 0 && x <= W && y >= 0 && y <= H - HUD_BAR_HEIGHT) {
            return { mode: "onscreen", x, y, distance };
        }
    }

    // Off screen or behind the camera: the clip-space x/y (not divided by w) still say which
    // side of the view the target is on. Straight behind with no sideways offset -> point down.
    let dx = clip[0];
    let dy = -clip[1];
    if (Math.hypot(dx, dy) < 1e-6) dy = 1;

    // push the arrow from the centre of the usable area out to its edge, along (dx, dy)
    const cx = W / 2;
    const cy = (H - HUD_BAR_HEIGHT) / 2;
    const halfW = cx - POINTER_MARGIN;
    const halfH = cy - POINTER_MARGIN;
    const scale = Math.min(halfW / Math.abs(dx || 1e-9), halfH / Math.abs(dy || 1e-9));
    return { mode: "edge", x: cx + dx * scale, y: cy + dy * scale, angle: Math.atan2(dy, dx), distance };
}

const pointerEl = {
    root: document.getElementById("targetPointer"),
    arrow: document.querySelector("#targetPointer .pointer-arrow"),
    label: document.querySelector("#targetPointer .pointer-label"),
};

function update_target_pointer(view) {
    const info = gameState.inLevelTransition || !gameState.started ? null : compute_target_pointer(view);
    pointerEl.root.classList.toggle("hidden", !info);
    if (!info) return;

    const color = gameState.passenger.hasPassenger ? "#ffcc00" : "#33ff66";
    show("pointerColor", color, c => pointerEl.root.style.color = c);
    show("pointerLabel", `${Math.round(info.distance)}m`, text => pointerEl.label.textContent = text);

    if (info.mode === "onscreen") {
        // small downward chevron + distance, floating above the pad
        pointerEl.root.style.transform = `translate(${info.x}px, ${info.y - 70}px)`;
        pointerEl.arrow.style.transform = "rotate(90deg)";
    } else {
        pointerEl.root.style.transform = `translate(${info.x}px, ${info.y}px)`;
        pointerEl.arrow.style.transform = `rotate(${info.angle}rad)`;
    }
}

function draw_shadow() {
    if (!scene.shadow.visible) return;
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);  // keep the framebuffer opaque
    gl.depthMask(false);
    walk_draw(scene.shadow, uniforms);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
}

// ---------- Main loop ----------

// Physics runs in fixed steps so the taxi behaves the same at any frame rate.
const FIXED_DT = 1 / 120;
const MAX_FRAME_TIME = 0.25;  // after a long stall, drop the backlog instead of simulating it all

let lastTime = performance.now();
let startTime = performance.now();
let physicsBacklog = 0;
let physicsTime = 0;  // seconds of simulated time (drives wind gusts)

function draw_frame(elapsed) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, crtEnabled ? sceneTarget.framebuffer : null);
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);

    const sky = scene_builder.get_weather_sky_color();
    gl.clearColor(sky[0], sky[1], sky[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const view = compute_view_matrix();
    set_global_uniforms(view);
    walk_draw(scene.root, uniforms);
    walk_draw(scene.passengerFigure, uniforms);
    draw_shadow();
    update_target_pointer(view);

    if (crtEnabled) {
        apply_effect(retroEffect, sceneTarget.texture, effectTarget.framebuffer, elapsed);
        apply_effect(crtEffect, effectTarget.texture, null, elapsed);
    }
}

// Advances moving platforms. The taxi rides the one it stands on, and is shoved by any that move into it.
function move_platforms() {
    const moved = scene_builder.update_movers(physicsTime);
    if (moved.length === 0) return;

    const p = taxiPhysics.position;
    for (const { node, delta } of moved) {
        if (taxiPhysics.onGround && taxiPhysics.groundNode === node) {
            p.x += delta[0];
            p.y += delta[1];
            p.z += delta[2];
        }
    }
    place_taxi(p.x, p.y, p.z);

    const bottom = taxi_bottom();
    for (const { node, delta } of moved) {
        if (node === taxiPhysics.groundNode) continue;
        const top = node.world_bounding.center[1] + node.world_bounding.halfsize[1];
        if (top - bottom > CONTACT_EPS && oriented_bounding_box_intersection(scene.taxi, node)) {
            p.x += delta[0];
            p.y += Math.max(0, delta[1]);
            p.z += delta[2];
            place_taxi(p.x, p.y, p.z);
        }
    }
}

function step_physics(frameTime) {
    physicsBacklog += frameTime;
    while (physicsBacklog >= FIXED_DT) {
        physicsBacklog -= FIXED_DT;
        physicsTime += FIXED_DT;
        const lives = gameState.lives;
        move_platforms();
        update_taxi(FIXED_DT);

        if (!gameState.isGameOver && taxiPhysics.position.y < scene.level.deathY) {
            lose_life(true);
        }
        // after a respawn, game over or level change, start fresh next frame
        if (gameState.lives !== lives || gameState.isGameOver || gameState.inLevelTransition) {
            physicsBacklog = 0;
            break;
        }
    }
}

function render(now) {
    const frameTime = Math.min(Math.max((now - lastTime) / 1000.0, 0), MAX_FRAME_TIME);
    const elapsed = (now - startTime) / 1000.0;
    lastTime = now;

    if (gameState.isGameOver) {
        physicsBacklog = 0;
        update_ui();
        requestAnimationFrame(render);
        return;
    }

    scene.time = elapsed;

    if (playing() && !gameState.inLevelTransition) {
        update_fare(frameTime);
        update_patience(frameTime);
        step_physics(frameTime);
    }

    update_camera(frameTime);
    scene_builder.update_lights(frameTime);
    update_ui();

    // only the taxi, the goal arrow and moving platforms move; everything else keeps the transform computed at load
    walk_update(scene.taxi, scene.root.world);
    scene_builder.update_goal_arrow();
    if (scene.level.goalArrow) walk_update(scene.level.goalArrow, scene.root.world);
    update_passenger_figure(elapsed);
    update_pad_glow(elapsed, update_shadow());
    draw_frame(elapsed);

    requestAnimationFrame(render);
}

// Start right away: textures stream in while the game runs (see create_texture placeholders).
set_crt(true);
generate_new_level();
show_start_screen();
requestAnimationFrame(render);
