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
    ...uniform_locations(program, ["uKa", "uKd", "uKs", "uAlpha", "uMaterialColor", "uBumpOn", "uTexOn", "uTexScale"]),
};

// per-frame uniforms
const global_uniforms = {
    uMVM: gl.getUniformLocation(program, "uModelViewMatrix"),
    uPM: gl.getUniformLocation(program, "uProjectionMatrix"),
    ...uniform_locations(program, ["uLightDir1", "uLightDir2", "uLightColor1", "uLightColor2", "uViewPos", "uBumpStrength", "uTex"]),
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
};

addEventListener("wheel", (e) => {
    camera.targetZoom = Math.max(0.5, Math.min(2.0, camera.targetZoom + e.deltaY * 0.001));
});

// chase camera behind the taxi, looking ahead along its heading
function update_camera(dt) {
    const { x, y, z } = taxiPhysics.position;
    const forwardX = Math.sin(taxiPhysics.heading);
    const forwardZ = Math.cos(taxiPhysics.heading);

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
    gl.uniformMatrix4fv(global_uniforms.uPM, false, projection);
    gl.uniformMatrix4fv(global_uniforms.uMVM, false, view);
    gl.uniform3fv(global_uniforms.uLightDir1, scene.lights.dir1);
    gl.uniform3fv(global_uniforms.uLightDir2, scene.lights.dir2);
    gl.uniform3fv(global_uniforms.uLightColor1, scene.lights.color1);
    gl.uniform3fv(global_uniforms.uLightColor2, scene.lights.color2);
    gl.uniform3fv(global_uniforms.uViewPos, scene.viewDirection);
    gl.uniform1f(global_uniforms.uBumpStrength, scene.bumpStrength);
}

// ---------- Game state ----------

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
    airDrag: 0.99,
    groundDrag: 0.9,
};

const gameState = {
    lives: 5,
    fuel: 100.0,
    maxFuel: 100.0,
    money: 0.0,
    fuelConsumptionRate: 4.0,  // per second of vertical thrust
    horizontalFuelRate: 2.0,   // per second of forward/backward thrust
    refuelRate: 33.0,          // per second on a refuel pad
    isRefueling: false,
    isGameOver: false,

    passenger: {
        hasPassenger: false,
        dropoffPlatform: null,
        currentFare: 0,
        fareDecayRate: 1.0,    // dollars per second
    },

    deliverCount: 0,
    deliverThreshold: 2,
    currentLevel: 1,
};

// a landing gets the first grade whose minimum impact speed it reaches
const LANDING_GRADES = {
    crash:   { minSpeed: 12.0, multiplier: 0.0 },
    rough:   { minSpeed: 8.0,  multiplier: 0.5 },
    ok:      { minSpeed: 5.0,  multiplier: 1.0 },
    good:    { minSpeed: 3.0,  multiplier: 1.5 },
    perfect: { minSpeed: 0.0,  multiplier: 2.0 },
};

function grade_landing(speed) {
    return Object.values(LANDING_GRADES).find(grade => speed >= grade.minSpeed);
}

// ---------- HUD & overlays ----------

const hud = {
    money: document.getElementById("moneyDisplay"),
    velocity: document.getElementById("velocityDisplay"),
    fuelBar: document.getElementById("fuelBar"),
    tripTimer: document.getElementById("tripTimer"),
    lifeIcons: document.querySelectorAll(".life-icon"),
};

function update_ui() {
    const v = taxiPhysics.velocity;
    hud.money.textContent = gameState.money.toFixed(2);
    hud.velocity.textContent = Math.round(Math.sqrt(v.x ** 2 + v.y ** 2 + v.z ** 2));

    hud.fuelBar.style.width = `${Math.max(0, (gameState.fuel / gameState.maxFuel) * 100)}%`;
    hud.fuelBar.style.background = gameState.isRefueling
        ? "linear-gradient(90deg, #00aaff, #00ffff)"
        : "linear-gradient(90deg, #ff6600, #ffcc00)";

    hud.lifeIcons.forEach((icon, i) => icon.classList.toggle("lost", i >= gameState.lives));

    if (gameState.passenger.hasPassenger) {
        const fare = gameState.passenger.currentFare;
        hud.tripTimer.textContent = `$${fare.toFixed(2)}`;
        hud.tripTimer.style.color = fare > 20 ? "#00ff00" : fare > 10 ? "#ffff00" : "#ff6600";
    } else {
        hud.tripTimer.textContent = "--";
        hud.tripTimer.style.color = "#888";
    }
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
}

function clear_passenger() {
    gameState.passenger.hasPassenger = false;
    gameState.passenger.dropoffPlatform = null;
    gameState.passenger.currentFare = 0;
}

function handle_crash() {
    gameState.lives--;
    play_overlay(["crashOverlay", "crashText"], 1200);

    if (gameState.lives > 0) {
        place_taxi_at_spawn();
        gameState.fuel = gameState.maxFuel;
        clear_passenger();
        scene_builder.setup_next_passenger();
    } else {
        trigger_game_over();
    }
}

function trigger_game_over() {
    gameState.isGameOver = true;
    Object.assign(taxiPhysics.velocity, { x: 0, y: 0, z: 0 });
    for (const action in inputKeys) inputKeys[action] = false;
    play_overlay(["gameOverOverlay", "gameOverText"]);
}

function restart_game() {
    gameState.isGameOver = false;
    gameState.lives = 5;
    gameState.money = 0;
    gameState.fuel = gameState.maxFuel;

    place_taxi_at_spawn();
    taxiPhysics.onGround = false;
    startTime = performance.now();

    hide_overlay(["gameOverOverlay", "gameOverText"]);
}

// R: respawn at the cost of a life
function reset_taxi() {
    if (gameState.lives <= 0) return;

    gameState.lives--;
    if (gameState.lives <= 0) {
        trigger_game_over();
        return;
    }

    place_taxi_at_spawn();
    gameState.fuel = gameState.maxFuel;
}

function handle_landing(grade, platform) {
    if (grade === LANDING_GRADES.crash) {
        handle_crash();
        return;
    }
    if (!platform) return;

    const passenger = gameState.passenger;
    if (platform.isPickupPlatform && !passenger.hasPassenger) {
        pickup_passenger(platform);
    } else if (platform.isDropoffPlatform && passenger.hasPassenger && platform === passenger.dropoffPlatform) {
        deliver_passenger(grade);
    }
}

function pickup_passenger(platform) {
    const passenger = gameState.passenger;
    passenger.hasPassenger = true;
    passenger.currentFare = 20 + Math.random() * 10;
    passenger.dropoffPlatform = scene_builder.get_random_dropoff_platform(platform);

    if (passenger.dropoffPlatform) {
        scene_builder.set_goal_arrow_target(passenger.dropoffPlatform);
    }
}

function deliver_passenger(grade) {
    gameState.money += gameState.passenger.currentFare * grade.multiplier;

    gameState.deliverCount++;
    if (gameState.deliverCount >= gameState.deliverThreshold) {
        go_to_next_level();
    }

    clear_passenger();
    scene_builder.setup_next_passenger();
}

function generate_new_level() {
    scene_builder.regenerate_level();
    clear_passenger();

    place_taxi_at_spawn();
    taxiPhysics.onGround = false;
    gameState.fuel = gameState.maxFuel;
    update_camera(0);
}

function go_to_next_level() {
    gameState.deliverCount = 0;

    if (gameState.currentLevel % 2 === 0 && gameState.currentLevel !== 2) {
        gameState.deliverThreshold += 1;
    }

    const bonusLife = gameState.lives < 5 && gameState.currentLevel % 5 === 0;
    if (bonusLife) gameState.lives++;

    gameState.currentLevel++;

    document.getElementById("levelText").textContent = `LEVEL ${gameState.currentLevel}`;
    document.getElementById("levelSubtext").textContent = bonusLife ? "+1 LIFE" : "FUEL RESTORED";
    play_overlay(["levelOverlay", "levelText", "levelSubtext"], 2000);

    Object.assign(taxiPhysics.velocity, { x: 0, y: 0, z: 0 });
    setTimeout(generate_new_level, 1500);
}

// ---------- Input ----------

const inputKeys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    thrust: false,
};

const KEY_ACTIONS = {
    ArrowUp: "forward", w: "forward", W: "forward",
    ArrowDown: "backward", s: "backward", S: "backward",
    ArrowLeft: "left", a: "left", A: "left",
    ArrowRight: "right", d: "right", D: "right",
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
            reset_taxi();
            break;
        case "n": case "N":
            generate_new_level();
            break;
        case "c": case "C":
            set_crt(!crtEnabled);
            break;
        case "t": case "T":
            scene_builder.set_random_weather();
            break;
        case "Enter":
            if (gameState.isGameOver) restart_game();
            break;
    }
});

document.addEventListener("keyup", (e) => {
    const action = KEY_ACTIONS[e.key];
    if (action) inputKeys[action] = false;
});

// ---------- Physics ----------

function consume_fuel(dt) {
    if (gameState.fuel <= 0) return;

    let fuelUsed = 0;
    if (inputKeys.thrust) fuelUsed += gameState.fuelConsumptionRate * dt;
    if (inputKeys.forward || inputKeys.backward) fuelUsed += gameState.horizontalFuelRate * dt;
    gameState.fuel = Math.max(0, gameState.fuel - fuelUsed);
}

function set_taxi_transform(x, y, z) {
    const translation = mat4Translate(mat4Identity(), [x, y, z]);
    const rotation = mat4RotateY(mat4Identity(), taxiPhysics.heading + Math.PI / 2);
    scene.taxi.local = multiplyMat4(translation, rotation);
}

function place_taxi(x, y, z) {
    set_taxi_transform(x, y, z);
    walk_update(scene.root, mat4Identity());
}

function set_flame(node, on, scale) {
    node.dynamic = mat4Scale(mat4Identity(), scale.map(s => on ? s : 0));
}

// Moves the taxi one axis at a time (y, then x, then z), resolving collisions after each step.
function update_taxi(dt) {
    const { position, velocity } = taxiPhysics;
    const passenger = gameState.passenger;

    consume_fuel(dt);
    const hasFuel = gameState.fuel > 0;

    const currentX = position.x;
    const currentY = position.y;
    const currentZ = position.z;

    if (inputKeys.left) taxiPhysics.heading += taxiPhysics.turnSpeed * dt;
    if (inputKeys.right) taxiPhysics.heading -= taxiPhysics.turnSpeed * dt;
    while (taxiPhysics.heading > Math.PI) taxiPhysics.heading -= 2 * Math.PI;
    while (taxiPhysics.heading < -Math.PI) taxiPhysics.heading += 2 * Math.PI;

    const forwardX = Math.sin(taxiPhysics.heading);
    const forwardZ = Math.cos(taxiPhysics.heading);
    const moveInput = (inputKeys.forward ? 1 : 0) - (inputKeys.backward ? 1 : 0);

    let accelX = 0;
    let accelZ = 0;
    if (moveInput !== 0 && hasFuel) {
        accelX = forwardX * moveInput * taxiPhysics.moveAccel;
        accelZ = forwardZ * moveInput * taxiPhysics.moveAccel;
    }
    const accelY = (inputKeys.thrust && hasFuel)
        ? taxiPhysics.thrustPower - taxiPhysics.gravity
        : -taxiPhysics.gravity;

    velocity.x += accelX * dt;
    velocity.y += accelY * dt;
    velocity.z += accelZ * dt;

    const drag = taxiPhysics.onGround ? taxiPhysics.groundDrag : taxiPhysics.airDrag;
    velocity.x *= drag;
    velocity.z *= drag;

    const horizSpeed = Math.sqrt(velocity.x ** 2 + velocity.z ** 2);
    if (horizSpeed > taxiPhysics.maxVelocityXZ) {
        const scale = taxiPhysics.maxVelocityXZ / horizSpeed;
        velocity.x *= scale;
        velocity.z *= scale;
    }
    if (velocity.y > taxiPhysics.maxVelocityY) velocity.y = taxiPhysics.maxVelocityY;

    // vertical: land on surfaces within 0.4 of their top, bump heads on the way up
    const wasOnGround = taxiPhysics.onGround;
    const impactVelocity = Math.min(velocity.y, 0);
    taxiPhysics.onGround = false;
    gameState.isRefueling = false;
    let landedPlatform = null;

    let newY = currentY + velocity.y * dt;
    place_taxi(currentX, newY, currentZ);

    const taxiCenterY = scene.taxi.world_bounding.center[1];
    const taxiHalfY = scene.taxi.world_bounding.halfsize[1];
    const taxiBottom = taxiCenterY - taxiHalfY;

    for (const hit of check_taxi_collisions(scene.taxi, scene.root)) {
        if (velocity.y > 0) {
            newY = currentY;
            velocity.y = 0;
            break;
        }

        const objTop = hit.max[1];
        if (taxiBottom >= objTop - 0.4 && taxiBottom <= objTop + 0.4) {
            taxiPhysics.onGround = true;
            landedPlatform = hit.node;
            if (hit.node.isRefuelStation) gameState.isRefueling = true;

            newY += (objTop + taxiHalfY) - taxiCenterY;
            velocity.y = 0;
            break;
        }
    }

    if (taxiPhysics.onGround) {
        if (!wasOnGround && impactVelocity < -0.5) {
            handle_landing(grade_landing(Math.abs(impactVelocity)), landedPlatform);
        } else if (landedPlatform && passenger.hasPassenger &&
                   landedPlatform.isDropoffPlatform && landedPlatform === passenger.dropoffPlatform) {
            handle_landing(LANDING_GRADES.good, landedPlatform);
        }
    }

    // horizontal: cancel movement along an axis on any overlap
    let newX = currentX + velocity.x * dt;
    place_taxi(newX, newY, currentZ);
    if (check_taxi_collisions(scene.taxi, scene.root).length > 0) {
        newX = currentX;
        velocity.x = 0;
    }

    let newZ = currentZ + velocity.z * dt;
    place_taxi(newX, newY, newZ);
    if (check_taxi_collisions(scene.taxi, scene.root).length > 0) {
        newZ = currentZ;
        velocity.z = 0;
    }

    // fell out of the world: back to spawn
    if (newY < -20) {
        const spawn = scene.level.spawn_position;
        newX = spawn.x;
        newY = spawn.y;
        newZ = spawn.z;
        Object.assign(velocity, { x: 0, y: 0, z: 0 });
    }
    Object.assign(position, { x: newX, y: newY, z: newZ });
    set_taxi_transform(newX, newY, newZ);

    if (gameState.isRefueling && gameState.fuel < gameState.maxFuel) {
        gameState.fuel = Math.min(gameState.maxFuel, gameState.fuel + gameState.refuelRate * dt);
    }

    set_flame(scene.taxi.thrustFlame1, inputKeys.forward && hasFuel, [0.3, 0.3, 0.5]);
    set_flame(scene.taxi.thrustFlame2, inputKeys.forward && hasFuel, [0.3, 0.3, 0.5]);
    set_flame(scene.taxi.leftFlame, inputKeys.left && hasFuel, [0.3, 0.4, 1.0]);
    set_flame(scene.taxi.rightFlame, inputKeys.right && hasFuel, [0.3, 0.4, 1.0]);
}

// ---------- Main loop ----------

let lastTime = performance.now();
let startTime = performance.now();

function draw_frame(elapsed) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, crtEnabled ? sceneTarget.framebuffer : null);
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);

    const sky = scene_builder.get_weather_sky_color();
    gl.clearColor(sky[0], sky[1], sky[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    set_global_uniforms(compute_view_matrix());
    walk_draw(scene.root, uniforms);

    if (crtEnabled) {
        apply_effect(retroEffect, sceneTarget.texture, effectTarget.framebuffer, elapsed);
        apply_effect(crtEffect, effectTarget.texture, null, elapsed);
    }
}

function render(now) {
    let dt = (now - lastTime) / 1000.0;
    if (dt > 0.05) dt = 0.016;
    const elapsed = (now - startTime) / 1000.0;
    lastTime = now;

    if (gameState.isGameOver) {
        update_ui();
        requestAnimationFrame(render);
        return;
    }

    const passenger = gameState.passenger;
    if (passenger.hasPassenger) {
        passenger.currentFare = Math.max(0, passenger.currentFare - passenger.fareDecayRate * dt);
    }

    scene.time = elapsed;
    update_taxi(dt);

    if (taxiPhysics.position.y < scene.level.deathY && gameState.lives > 0) {
        handle_crash();
    }

    update_camera(dt);
    scene_builder.update_lights();
    update_ui();

    walk_update(scene.root, mat4Identity());
    draw_frame(elapsed);

    requestAnimationFrame(render);
}

window.onload = () => {
    generate_new_level();
    requestAnimationFrame(render);
};
