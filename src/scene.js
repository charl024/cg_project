function create_scene(gl, program) {
    const textures = {
        grass: create_texture(gl, "src/textures/grass_tex.jpg"),
        red_brick: create_texture(gl, "src/textures/red_brick_tex.jpg"),
        snow: create_texture(gl, "src/textures/snow_tex.jpg"),
        lava: create_texture(gl, "src/textures/lava_tex_animated.webm"),
    };

    const shapes = {
        cube: make_shape(gl, program, cube_data),
        cone: make_shape(gl, program, () => cone_data(30, 1, 1, 1)),
        cylinder: make_shape(gl, program, () => cylinder_data(30, 1, 1, 1)),
    };

    const WEATHER_TYPES = {
        clear:    { name: "Clear",    skyColor: [0.0, 0.0, 0.0],    light1: [0.7, 0.7, 0.65], light2: [0.3, 0.3, 0.4],  fog: 0.0,   rain: 0.0, snow: 0.0 },
        sunset:   { name: "Sunset",   skyColor: [0.15, 0.05, 0.02], light1: [1.0, 0.5, 0.2],  light2: [0.6, 0.3, 0.4],  fog: 0.0,   rain: 0.0, snow: 0.0 },
        space:    { name: "Space",    skyColor: [0.0, 0.0, 0.02],   light1: [0.5, 0.5, 0.6],  light2: [0.2, 0.2, 0.3],  fog: 0.0,   rain: 0.0, snow: 0.0 },
        foggy:    { name: "Foggy",    skyColor: [0.3, 0.3, 0.35],   light1: [0.5, 0.5, 0.5],  light2: [0.4, 0.4, 0.4],  fog: 0.02,  rain: 0.0, snow: 0.0 },
        storm:    { name: "Storm",    skyColor: [0.05, 0.05, 0.08], light1: [0.3, 0.3, 0.35], light2: [0.2, 0.2, 0.25], fog: 0.01,  rain: 1.0, snow: 0.0 },
        rainy:    { name: "Rainy",    skyColor: [0.15, 0.15, 0.2],  light1: [0.4, 0.4, 0.45], light2: [0.3, 0.3, 0.35], fog: 0.005, rain: 0.7, snow: 0.0 },
        snowy:    { name: "Snowy",    skyColor: [0.25, 0.25, 0.3],  light1: [0.6, 0.6, 0.7],  light2: [0.4, 0.4, 0.5],  fog: 0.01,  rain: 0.0, snow: 1.0 },
        blizzard: { name: "Blizzard", skyColor: [0.4, 0.4, 0.45],   light1: [0.5, 0.5, 0.55], light2: [0.4, 0.4, 0.45], fog: 0.02,  rain: 0.0, snow: 1.5 },
        dawn:     { name: "Dawn",     skyColor: [0.1, 0.05, 0.1],   light1: [0.8, 0.6, 0.7],  light2: [0.4, 0.3, 0.5],  fog: 0.0,   rain: 0.0, snow: 0.0 },
    };
    const WEATHER_LIST = Object.keys(WEATHER_TYPES);

    // Gameplay effects. wind: push in units/s² while airborne; gust: how much it varies (0..1);
    // groundDrag: replaces the taxi's ground friction (closer to 1 = more slippery); fareBonus: fare multiplier.
    const WEATHER_EFFECTS = {
        storm:    { wind: 3.0, gust: 0.8 },
        rainy:    { wind: 1.0, gust: 0.3 },
        snowy:    { groundDrag: 0.98 },
        blizzard: { wind: 2.5, gust: 0.5, groundDrag: 0.98 },
        foggy:    { fareBonus: 1.25 },
    };
    for (const [type, effects] of Object.entries(WEATHER_EFFECTS)) Object.assign(WEATHER_TYPES[type], effects);

    const MAX_LEVELS = 4;
    const BASE_WIDTH = 50;
    const BASE_LENGTH = 50;
    const MAX_PLATFORMS = 40;
    const ARROW_OFFSET_Y = 10.0;
    const REFUEL_X = 10;
    const REFUEL_Z = -25;
    const SPAWN_CLEARANCE = 0.6;  // taxi origin above a surface; its box bottom sits 0.5 below the origin

    function empty_level() {
        return {
            spawn_position: null,
            platforms: [],
            colliders: [],
            terrainColliders: [],
            gpuShapes: [],       // per-level shapes to free when the level is replaced
            goalArrow: null,
            arrowTarget: null,
            movers: [],          // platforms that slide or bob (see add_mover)
            currentPickupPlatform: null,
            currentDropoffPlatform: null,
            deathY: -20,
        };
    }

    const state = {
        bumpStrength: 100.0,
        viewDirection: [0, 0, 0],
        time: 0.0,
        weather: { current: "clear", config: WEATHER_TYPES.clear, windAngle: 0 },
        lights: {
            dir1: norm([-0.3, -1.0, -0.2]),
            dir2: norm([0.2, -1.0, 0.4]),
            color1: [0.7, 0.7, 0.65],
            color2: [0.3, 0.3, 0.4],
        },
        root: null,
        taxi: null,
        level: empty_level(),
        // flattened disc under the taxi; drawn separately with blending
        shadow: create_model_node({ shape: shapes.cylinder, material: shadow_material }),
        passengerFigure: null,
    };

    // Small waving person shown on the pickup pad. Origin at the feet.
    function build_passenger_figure() {
        const figure = create_model_node({ scale: [1.5, 1.5, 1.5] });
        const body = create_model_node({ scale: [0.28, 0.9, 0.28], shape: shapes.cylinder, material: passenger_shirt_materials[0] });
        const head = create_model_node({ position: [0, 1.1, 0], scale: [0.17, 0.17, 0.17], shape: shapes.cube, material: passenger_skin_material });
        const shoulder = create_model_node({ position: [0.3, 0.8, 0] });
        const arm = create_model_node({ position: [0, 0.32, 0], scale: [0.06, 0.32, 0.06], shape: shapes.cube, material: passenger_skin_material });

        shoulder.wtransform_cb = () => mat4RotateZ(mat4Identity(), -0.4 + 0.5 * Math.sin(state.time * 9));  // wave
        add_children(shoulder, arm);
        for (const part of [body, head, shoulder]) add_children(figure, part);
        figure.body = body;
        figure.hidden = true;
        return figure;
    }
    state.passengerFigure = build_passenger_figure();

    // Cube node; the unit cube spans [-1, 1], so `scale` is the box's half-size.
    function box(position, scale, material, texture = null, rotation = [0, 0, 0]) {
        const node = create_model_node({ position, rotation, scale, shape: shapes.cube, material, texture });
        node.center = position;
        node.halfSize = scale;
        node.collidable = true;
        return node;
    }

    function with_texture_scale(material, textureScale) {
        return { ...material, textureScale };
    }

    function top_of(node) {
        return node.center[1] + node.halfSize[1];
    }

    function add_platform(base, node, { refuel = false, spawn = false } = {}) {
        if (refuel) node.isRefuelStation = true;
        if (spawn) node.isSpawnPlatform = true;
        state.level.platforms.push(node);
        add_children(base, node);
        return node;
    }

    function spawn_on(platform) {
        return { x: platform.center[0], y: top_of(platform) + SPAWN_CLEARANCE, z: platform.center[2] };
    }

    // taxi

    function build_taxi(spawn) {
        const taxi = create_model_node({ position: [spawn.x, spawn.y, spawn.z] });

        const part = (position, scale, shape, material, rotation = [0, 0, 0]) => {
            const node = create_model_node({ position, rotation, scale, shape, material });
            add_children(taxi, node);
            return node;
        };

        part([0.0, 0.0, 0.0], [1.8, 0.5, 0.8], shapes.cube, taxi_paint_material);
        part([0.0, 0.5, 0.0], [1.2, 0.4, 0.75], shapes.cube, taxi_paint_material);
        part([0.5, 0.5, 0.0], [0.3, 0.35, 0.76], shapes.cube, taxi_windshield_material);
        part([0.0, 0.95, 0.0], [0.4, 0.15, 0.25], shapes.cube, taxi_sign_material);

        for (const [x, z] of [[0.6, 0.65], [0.6, -0.65], [-0.6, 0.65], [-0.6, -0.65]]) {
            part([x, -0.4, z], [0.3, 0.3, 0.2], shapes.cylinder, taxi_tire_material, [0, 0, Math.PI / 2]);
        }

        taxi.thrustFlame1 = part([2.2, -0.3, -0.5], [0.5, 8.0, 0.5], shapes.cone, thrust_flame_material, [0, -Math.PI / 2, 0]);
        taxi.thrustFlame2 = part([2.2, -0.3, 0.5], [1.0, 8.0, 1.0], shapes.cone, thrust_flame_material, [0, -Math.PI / 2, 0]);
        taxi.leftFlame = part([0.0, 0.0, -1.4], [0.5, 1.0, 0.5], shapes.cone, side_flame_material, [Math.PI * 2, 0, 0]);
        taxi.rightFlame = part([0.0, 0.0, 1.4], [0.5, 1.0, 0.5], shapes.cone, side_flame_material, [Math.PI, 0, 0]);

        // jets start off; update_taxi sizes them while thrusting
        for (const jet of [taxi.thrustFlame1, taxi.thrustFlame2, taxi.leftFlame, taxi.rightFlame]) {
            jet.dynamic = mat4Scale(mat4Identity(), [0, 0, 0]);
        }

        taxi.bounding = { min: [-1.0, -0.5, -0.5], max: [1.0, 1.0, 0.5] };
        return taxi;
    }

    // level selection

    let currentLevelType = 0;

    function generate_level() {
        let lvl;
        if (currentLevelType !== 0 && Math.random() < 0.8) {
            const options = [];
            for (let i = 1; i <= MAX_LEVELS; i++) {
                if (i !== currentLevelType) options.push(i);
            }
            lvl = options[Math.floor(Math.random() * options.length)];
        } else {
            lvl = Math.ceil(Math.random() * MAX_LEVELS);
        }
        currentLevelType = lvl;

        switch (lvl) {
            case 1: return generate_mountain_level();
            case 3: return generate_lava_sea_level();
            case 4: return generate_spiral_staircase_level();
            default: return generate_brick_tower_level();
        }
    }

    // terrain levels (brick towers, mountains)

    function terrain_params(max_hill_height, freq) {
        const grid = 25;
        return {
            max_hill_height,
            freq,
            grid_width: grid,
            grid_length: grid,
            cell_width: (2 * BASE_WIDTH) / grid,
            cell_length: (2 * BASE_LENGTH) / grid,
        };
    }

    function grid_cell(t, worldX, worldZ) {
        return [
            Math.max(0, Math.min(t.grid_width - 1, Math.floor((worldX + BASE_WIDTH) / t.cell_width))),
            Math.max(0, Math.min(t.grid_length - 1, Math.floor((worldZ + BASE_LENGTH) / t.cell_length)))
        ];
    }

    function sample_terrain_height(t, gridX, gridZ) {
        const n = (perlin_noise(gridX * t.freq, gridZ * t.freq) + 1.0) / 2.0;
        return Math.round(n * t.max_hill_height);
    }

    // a terrain column of height h is a box centred at h/2 - 5 with half-height h + 1
    function hill_center_y(h) {
        return h / 2 - 5;
    }

    function hill_top(h) {
        return hill_center_y(h) + h + 1;
    }

    function terrain_top_at(t, worldX, worldZ) {
        return hill_top(sample_terrain_height(t, ...grid_cell(t, worldX, worldZ)));
    }

    function generate_brick_tower_level() {
        const base = create_model_node();
        const t = terrain_params(8, 0.1);
        reseed_perlin();

        generate_perlin_terrain(base, t, grass_material, textures.grass);
        state.level.spawn_position = select_taxi_spawn_position(t);
        create_refuel_tower(base, t);
        generate_tower_platforms(base, t);
        add_goal_arrow(base);
        return base;
    }

    function generate_mountain_level() {
        const base = create_model_node();
        const t = terrain_params(100, 0.02);
        reseed_perlin();

        generate_perlin_terrain(base, t, snow_material, textures.snow);
        state.level.spawn_position = select_taxi_spawn_position(t);
        create_refuel_tower(base, t);
        generate_mountain_cliff_platforms(base, t);

        if (state.level.platforms.length > 0) {
            const spawnPlatform = select_spawn_platform();
            spawnPlatform.isSpawnPlatform = true;
            state.level.spawn_position = spawn_on(spawnPlatform);
        }

        add_goal_arrow(base);
        return base;
    }

    // The terrain is drawn as one merged mesh; each column keeps an invisible box for collisions.
    function generate_perlin_terrain(base, t, material, texture) {
        const columns = [];
        for (let z = 0; z < t.grid_length; z++) {
            for (let x = 0; x < t.grid_width; x++) {
                const h = sample_terrain_height(t, x, z);
                const center = [
                    -BASE_WIDTH + x * t.cell_width + t.cell_width / 2,
                    hill_center_y(h),
                    -BASE_LENGTH + z * t.cell_length + t.cell_length / 2
                ];
                // half-size is half a cell so neighbouring columns tile without overlapping
                const halfSize = [t.cell_width / 2, h + 1, t.cell_length / 2];
                columns.push({ center, halfSize, textureScale: [t.cell_width / 8.0, (h + 1) / 8.0] });

                const collider = create_model_node({ position: center, scale: halfSize });
                collider.center = center;
                collider.halfSize = halfSize;
                walk_update(collider, mat4Identity());
                state.level.terrainColliders.push(collider);
            }
        }

        const mesh = make_shape(gl, program, () => merged_box_geometry(columns));
        state.level.gpuShapes.push(mesh);
        add_children(base, create_model_node({ shape: mesh, material, texture }));
    }

    function select_taxi_spawn_position(t) {
        const gxMin = Math.floor((-BASE_WIDTH / 2 + BASE_WIDTH) / t.cell_width);
        const gxMax = Math.floor((BASE_WIDTH / 2 + BASE_WIDTH) / t.cell_width);
        const gzMin = Math.floor((-BASE_LENGTH + 10 + BASE_LENGTH) / t.cell_length);
        const gzMax = Math.floor((-BASE_LENGTH / 2 + BASE_LENGTH) / t.cell_length);
        const MIN_REFUEL_DIST = 12;

        // pick the sampled cell farthest from the refuel tower
        let best = null;
        for (let attempt = 0; attempt < 50; attempt++) {
            const gx = Math.max(0, Math.min(t.grid_width - 1, gxMin + Math.floor(Math.random() * (gxMax - gxMin + 1))));
            const gz = Math.max(0, Math.min(t.grid_length - 1, gzMin + Math.floor(Math.random() * (gzMax - gzMin + 1))));
            const x = -BASE_WIDTH + gx * t.cell_width + t.cell_width / 2;
            const z = -BASE_LENGTH + gz * t.cell_length + t.cell_length / 2;

            const distToRefuel = Math.hypot(x - REFUEL_X, z - REFUEL_Z);
            if (distToRefuel < MIN_REFUEL_DIST) continue;
            if (!best || distToRefuel > best.distToRefuel) best = { x, z, distToRefuel };
        }

        const x = best ? best.x : 0;
        const z = best ? best.z : -BASE_LENGTH * 0.75;
        return { x, y: terrain_top_at(t, x, z) + SPAWN_CLEARANCE, z };
    }

    function select_spawn_platform() {
        const MIN_REFUEL_DIST = 15;
        const MIN_PLATFORM_SPACING = 8;
        const EDGE_MARGIN = 10;
        const platforms = state.level.platforms;
        const farFromRefuel = p => Math.hypot(p.center[0] - REFUEL_X, p.center[2] - REFUEL_Z) >= MIN_REFUEL_DIST;

        const valid = platforms.filter(platform => {
            if (!farFromRefuel(platform)) return false;
            return !platforms.some(other => other !== platform &&
                Math.hypot(platform.center[0] - other.center[0], platform.center[2] - other.center[2]) < MIN_PLATFORM_SPACING);
        });

        if (valid.length === 0) {
            return platforms.find(farFromRefuel) || platforms[0];
        }

        const interior = valid.filter(p =>
            Math.abs(p.center[0]) <= BASE_WIDTH - EDGE_MARGIN && Math.abs(p.center[2]) <= BASE_LENGTH - EDGE_MARGIN);
        const candidates = interior.length > 0 ? interior : valid;
        return candidates[Math.floor(Math.random() * candidates.length)];
    }

    function create_refuel_tower(base, t) {
        const towerHeight = 3;
        const y = terrain_top_at(t, REFUEL_X, REFUEL_Z) + towerHeight / 2 - 0.5;

        const tower = box([REFUEL_X, y, REFUEL_Z], [4.2, towerHeight, 4.2], metal_blue_material);
        tower.isRefuelStation = true;
        add_children(base, tower);
    }

    function generate_tower_platforms(base, t) {
        const spawn = state.level.spawn_position;
        const bounds = {
            xmin: -BASE_WIDTH + 8, xmax: BASE_WIDTH - 8,
            ymin: 0, ymax: 0,
            zmin: -BASE_LENGTH + 8, zmax: BASE_LENGTH - 8
        };

        for (const point of get_spaced_points(bounds, 12, 30, MAX_PLATFORMS, false)) {
            if (Math.hypot(point.x - spawn.x, point.z - spawn.z) < 15) continue;
            if (Math.hypot(point.x - REFUEL_X, point.z - REFUEL_Z) < 8) continue;

            const towerHeight = 4 + Math.random() * 10;
            const y = terrain_top_at(t, point.x, point.z) + towerHeight / 2 - 0.5;
            const material = with_texture_scale(metal_red_material, [1.0, towerHeight / 2.0]);

            add_platform(base, box([point.x, y, point.z], [3.0, towerHeight, 3.0], material, textures.red_brick));
        }
    }

    function generate_mountain_cliff_platforms(base, t) {
        const spawn = state.level.spawn_position;
        const bounds = {
            xmin: -BASE_WIDTH + 6, xmax: BASE_WIDTH - 6,
            ymin: 0, ymax: 0,
            zmin: -BASE_LENGTH + 6, zmax: BASE_LENGTH - 6
        };

        for (const point of get_spaced_points(bounds, 18, 40, 10, false)) {
            if (Math.hypot(point.x - spawn.x, point.z - spawn.z) < 20) continue;
            if (Math.hypot(point.x - REFUEL_X, point.z - REFUEL_Z) < 12) continue;

            const y = terrain_top_at(t, point.x, point.z) - 1 + 8 + Math.random() * 20;
            add_platform(base, box([point.x, y, point.z], [4.0, 1.0, 4.0], blue_material));
        }
    }

    // floating-platform levels (lava sea, spiral)

    function generate_lava_sea_level() {
        const base = create_model_node();

        add_children(base, box([0.0, -10.0, 0.0], [200.0, 1.0, 200.0], lava_material, textures.lava));
        state.level.deathY = -8;

        const spawnX = 0, spawnZ = -30;
        const spawnPlatform = add_platform(base, box([spawnX, 5, spawnZ], [6.0, 1.0, 6.0], metal_gray_material), { spawn: true });
        state.level.spawn_position = spawn_on(spawnPlatform);

        const refuelX = 25, refuelZ = 25;
        add_platform(base, box([refuelX, 8, refuelZ], [5.0, 1.0, 5.0], metal_blue_material), { refuel: true });

        const bounds = {
            xmin: -BASE_WIDTH + 10, xmax: BASE_WIDTH - 10,
            ymin: 0, ymax: 0,
            zmin: -BASE_LENGTH + 10, zmax: BASE_LENGTH - 10
        };

        for (const point of get_spaced_points(bounds, 25, 40, 15, false)) {
            if (Math.hypot(point.x - spawnX, point.z - spawnZ) < 15) continue;
            if (Math.hypot(point.x - refuelX, point.z - refuelZ) < 12) continue;

            const y = 3 + Math.random() * 15;
            const p = add_platform(base, box([point.x, y, point.z], [4.0, 1.0, 4.0], metal_gray_material));
            // every third platform slides back and forth along x or z
            if (state.level.platforms.length % 3 === 0) {
                add_mover(p, Math.random() < 0.5 ? [1, 0, 0] : [0, 0, 1], 4.0, 6.0);
            }
        }

        add_goal_arrow(base);
        return base;
    }

    function generate_spiral_staircase_level() {
        const base = create_model_node();

        const tower_height = 120.0;
        const platform_radius = 22.0;
        const num_platforms = 15;
        const vertical_step = tower_height / num_platforms;

        const spawnPlatform = add_platform(base, box([0, 3.0, -18], [6, 1, 6], metal_gray_material), { spawn: true });
        state.level.spawn_position = spawn_on(spawnPlatform);

        add_platform(base, box([0, tower_height * 0.45, platform_radius], [6, 1, 6], metal_blue_material), { refuel: true });

        for (let i = 0; i < num_platforms; i++) {
            const angle = i * 0.5;
            const position = [
                Math.cos(angle) * platform_radius,
                3 + i * vertical_step,
                Math.sin(angle) * platform_radius
            ];
            const step = add_platform(base, box(position, [5.0, 1.0, 3.0], metal_red_material, null, [0, angle + Math.PI / 2, 0]));
            if (i % 3 === 2) add_mover(step, [0, 1, 0], 2.0, 4.5);
        }

        add_goal_arrow(base);
        return base;
    }

    // moving platforms

    // amplitude and period are scaled by the level's difficulty (bigger, faster at higher levels)
    function add_mover(node, axis, amplitude, period) {
        const scale = levelDifficulty.moverScale;
        node.mover = {
            axis,
            amplitude: amplitude * scale,
            period: period / Math.sqrt(scale),
            phase: Math.random() * 2 * Math.PI,
            base: [...node.center],
        };
        state.level.movers.push(node);
    }

    // Moves every mover to its position at time t. Returns [{ node, delta }] for this update.
    function update_movers(t) {
        const moved = [];
        for (const node of state.level.movers) {
            const m = node.mover;
            const offset = m.amplitude * Math.sin((2 * Math.PI * t) / m.period + m.phase);
            const target = m.base.map((b, i) => b + m.axis[i] * offset);
            const delta = target.map((v, i) => v - node.center[i]);
            set_node_position(node, target);
            walk_update(node, state.root.world);
            moved.push({ node, delta });
        }
        return moved;
    }

    // keeps the goal arrow above its (possibly moving) target
    function update_goal_arrow() {
        const arrow = state.level.goalArrow;
        const target = state.level.arrowTarget;
        if (!arrow || !target) return;
        arrow.local = mat4Translate(mat4Identity(), [target.center[0], top_of(target) + ARROW_OFFSET_Y, target.center[2]]);
    }

    // goal arrow & passengers

    // platforms a new passenger may wait on
    function pickup_candidates(exclude = null) {
        return state.level.platforms.filter(p => !p.isRefuelStation && !p.isSpawnPlatform && p !== exclude);
    }

    function add_goal_arrow(base) {
        const candidates = pickup_candidates();
        if (candidates.length === 0) return;

        const pickup = candidates[Math.floor(Math.random() * candidates.length)];
        pickup.isPickupPlatform = true;
        state.level.currentPickupPlatform = pickup;

        const tail = box([pickup.center[0], top_of(pickup) + ARROW_OFFSET_Y, pickup.center[2]], [0.4, 2.0, 0.4], goal_arrow_green_material);
        const head = create_model_node({
            position: [0.0, -1.5, 0.0],
            rotation: [-Math.PI / 2, 0, 0],
            scale: [2.0, 2.0, 0.5],
            shape: shapes.cone,
            material: goal_arrow_green_material,
        });
        tail.isGoalArrow = true;
        tail.collidable = false;
        head.isGoalArrow = true;

        // bob and spin
        tail.wtransform_cb = () => {
            let d = mat4Translate(mat4Identity(), [0, Math.sin(state.time * 2.0) * 0.5, 0]);
            d = mat4RotateY(d, state.time * 1.5);
            return mat4Scale(d, [0.5, 2.0, 0.5]);
        };

        add_children(tail, head);
        add_children(base, tail);
        state.level.goalArrow = tail;
        state.level.arrowTarget = pickup;
    }

    function point_goal_arrow_at(platform, material) {
        const arrow = state.level.goalArrow;
        if (!arrow) return;
        state.level.arrowTarget = platform;
        update_goal_arrow();
        arrow.material = material;
        arrow.children[0].material = material;
    }

    // Picks a destination for a passenger boarding at pickupPlatform and points the arrow at it.
    // Returns null (and leaves the pickup untouched) when there is nowhere to go.
    function assign_dropoff(pickupPlatform) {
        const candidates = state.level.platforms.filter(p => !p.isRefuelStation && p !== pickupPlatform);
        if (candidates.length === 0) return null;

        const dropoff = candidates[Math.floor(Math.random() * candidates.length)];
        pickupPlatform.isPickupPlatform = false;
        dropoff.isDropoffPlatform = true;
        state.level.currentPickupPlatform = null;
        state.level.currentDropoffPlatform = dropoff;

        point_goal_arrow_at(dropoff, goal_arrow_yellow_material);
        return dropoff;
    }

    // Clears the current pickup/dropoff and chooses a new pickup, avoiding the platform
    // the taxi is parked on after a delivery.
    // `avoid`: a pad not to reuse (e.g. where a passenger just gave up waiting)
    function setup_next_passenger(avoid = null) {
        const lvl = state.level;
        const parkedOn = avoid || lvl.currentDropoffPlatform;

        for (const p of [lvl.currentPickupPlatform, lvl.currentDropoffPlatform]) {
            if (p) {
                p.isPickupPlatform = false;
                p.isDropoffPlatform = false;
            }
        }
        lvl.currentPickupPlatform = null;
        lvl.currentDropoffPlatform = null;

        let candidates = pickup_candidates(parkedOn);
        if (candidates.length === 0) candidates = pickup_candidates();
        if (candidates.length === 0) return;

        const pickup = candidates[Math.floor(Math.random() * candidates.length)];
        pickup.isPickupPlatform = true;
        lvl.currentPickupPlatform = pickup;
        point_goal_arrow_at(pickup, goal_arrow_green_material);
    }

    // weather & lights

    function update_lights(dt = 0) {
        const weather = state.weather.config;
        state.lights.color1 = [...weather.light1];
        state.lights.color2 = [...weather.light2];

        // lightning: about 1.2 flashes per second regardless of frame rate
        if (state.weather.current === "storm" && Math.random() < 1 - Math.pow(0.98, dt * 60)) {
            state.lights.color1 = [1.0, 1.0, 1.2];
            state.lights.color2 = [0.8, 0.8, 1.0];
        }
    }

    function set_weather(type) {
        state.weather.current = type;
        state.weather.config = WEATHER_TYPES[type];
        state.weather.windAngle = Math.random() * 2 * Math.PI;
        update_lights();
    }

    function set_random_weather() {
        set_weather(WEATHER_LIST[Math.floor(Math.random() * WEATHER_LIST.length)]);
    }

    // horizontal wind acceleration [x, z] at time t: gusting strength, direction wandering ±15°
    function get_wind(t) {
        const w = state.weather.config;
        if (!w.wind) return [0, 0];
        const gust = 1 + w.gust * (0.6 * Math.sin(1.3 * t) + 0.4 * Math.sin(2.9 * t + 1.7));
        const angle = state.weather.windAngle + 0.25 * Math.sin(0.7 * t);
        return [Math.cos(angle) * w.wind * gust, Math.sin(angle) * w.wind * gust];
    }

    let levelDifficulty = { moverScale: 1 };

    function regenerate_level(difficulty = { moverScale: 1 }) {
        levelDifficulty = difficulty;
        for (const shape of state.level.gpuShapes) shape.dispose();
        state.level = empty_level();
        set_random_weather();

        const base = generate_level();
        state.level.colliders = [
            ...state.level.terrainColliders,
            ...collect_nodes(base).filter(n => n.collidable)
        ];

        state.taxi = build_taxi(state.level.spawn_position);
        add_children(base, state.taxi);
        state.root = base;
        walk_update(base, mat4Identity());

        return state.level.spawn_position;
    }

    update_lights();

    return {
        state,
        update_lights,
        regenerate_level,
        assign_dropoff,
        setup_next_passenger,
        set_random_weather,
        set_weather,
        update_movers,
        update_goal_arrow,
        get_wind,
        get_ground_drag: () => state.weather.config.groundDrag,
        get_fare_bonus: () => state.weather.config.fareBonus ?? 1,
        get_weather_sky_color: () => state.weather.config.skyColor,
        get_weather_name: () => state.weather.config.name,
        get_fog_density: () => state.weather.config.fog,
        get_rain_intensity: () => state.weather.config.rain,
        get_snow_intensity: () => state.weather.config.snow,
    };
}
