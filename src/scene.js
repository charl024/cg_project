function create_scene(gl, program) {
    const textures = {
        grass: create_texture(gl, "src/textures/grass_tex.png"),
        red_brick: create_texture(gl, "src/textures/red_brick_tex.png"),
        snow: create_texture(gl, "src/textures/snow_tex.jpg"),
        lava: create_texture(gl, "src/textures/lava_tex_animated.webm"),
    };

    const shapes = {
        cube: make_shape(gl, program, cube_data),
        cone: make_shape(gl, program, () => cone_data(30, 30, 1, 1)),
        cylinder: make_shape(gl, program, () => cylinder_data(30, 30, 1, 1)),
    };

    const WEATHER_TYPES = {
        clear:    { name: "Clear",    skyColor: [0.0, 0.0, 0.0],    light1: [0.7, 0.7, 0.65], light2: [0.3, 0.3, 0.4],  rain: 0.0, snow: 0.0 },
        sunset:   { name: "Sunset",   skyColor: [0.15, 0.05, 0.02], light1: [1.0, 0.5, 0.2],  light2: [0.6, 0.3, 0.4],  rain: 0.0, snow: 0.0 },
        space:    { name: "Space",    skyColor: [0.0, 0.0, 0.02],   light1: [0.5, 0.5, 0.6],  light2: [0.2, 0.2, 0.3],  rain: 0.0, snow: 0.0 },
        foggy:    { name: "Foggy",    skyColor: [0.3, 0.3, 0.35],   light1: [0.5, 0.5, 0.5],  light2: [0.4, 0.4, 0.4],  rain: 0.0, snow: 0.0 },
        storm:    { name: "Storm",    skyColor: [0.05, 0.05, 0.08], light1: [0.3, 0.3, 0.35], light2: [0.2, 0.2, 0.25], rain: 1.0, snow: 0.0 },
        rainy:    { name: "Rainy",    skyColor: [0.15, 0.15, 0.2],  light1: [0.4, 0.4, 0.45], light2: [0.3, 0.3, 0.35], rain: 0.7, snow: 0.0 },
        snowy:    { name: "Snowy",    skyColor: [0.25, 0.25, 0.3],  light1: [0.6, 0.6, 0.7],  light2: [0.4, 0.4, 0.5],  rain: 0.0, snow: 1.0 },
        blizzard: { name: "Blizzard", skyColor: [0.4, 0.4, 0.45],   light1: [0.5, 0.5, 0.55], light2: [0.4, 0.4, 0.45], rain: 0.0, snow: 1.5 },
        dawn:     { name: "Dawn",     skyColor: [0.1, 0.05, 0.1],   light1: [0.8, 0.6, 0.7],  light2: [0.4, 0.3, 0.5],  rain: 0.0, snow: 0.0 },
    };
    const WEATHER_LIST = Object.keys(WEATHER_TYPES);

    const MAX_LEVELS = 4;
    const BASE_WIDTH = 50;
    const BASE_LENGTH = 50;
    const MAX_PLATFORMS = 40;
    const ARROW_OFFSET_Y = 10.0;
    const REFUEL_X = 10;
    const REFUEL_Z = -25;

    function empty_level() {
        return {
            spawn_position: null,
            platforms: [],
            goalArrow: null,
            currentPickupPlatform: null,
            currentDropoffPlatform: null,
            deathY: -100,
        };
    }

    const state = {
        bumpStrength: 100.0,
        viewDirection: [0, 0, 0],
        time: 0.0,
        weather: { current: "clear", config: WEATHER_TYPES.clear },
        lights: {
            dir1: norm([-0.3, -1.0, -0.2]),
            dir2: norm([0.2, -1.0, 0.4]),
            color1: [0.7, 0.7, 0.65],
            color2: [0.3, 0.3, 0.4],
        },
        root: null,
        taxi: null,
        level: empty_level(),
    };

    function box(position, scale, material, texture = null, rotation = [0, 0, 0]) {
        return create_model_node({ position, rotation, scale, shape: shapes.cube, material, texture });
    }

    function add_platform(base, p, location, isRefuelStation = false) {
        p.platformLocation = location;
        if (isRefuelStation) p.isRefuelStation = true;
        state.level.platforms.push(p);
        add_children(base, p);
    }

    function top_of(platform) {
        const loc = platform.platformLocation;
        return loc.y + loc.h / 2;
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

    function terrain_height_at(t, worldX, worldZ) {
        return sample_terrain_height(t, ...grid_cell(t, worldX, worldZ));
    }

    function generate_brick_tower_level() {
        const base = create_level_root();
        const t = terrain_params(8, 0.1);

        generate_perlin_terrain(base, t, grass_material, textures.grass);
        state.level.spawn_position = select_taxi_spawn_position(t);
        create_refuel_tower(base, t);
        generate_tower_platforms(base, t);
        add_goal_arrow(base);
        return base;
    }

    function generate_mountain_level() {
        const base = create_level_root();
        const t = terrain_params(100, 0.02);

        generate_perlin_terrain(base, t, snow_material, textures.snow);
        state.level.spawn_position = select_taxi_spawn_position(t);
        create_refuel_tower(base, t);
        generate_mountain_cliff_platforms(base, t);

        if (state.level.platforms.length > 0) {
            const loc = select_spawn_platform().platformLocation;
            state.level.spawn_position = { x: loc.x, y: loc.y + loc.h / 2 + 1.5, z: loc.z };
        }

        add_goal_arrow(base);
        return base;
    }

    function generate_perlin_terrain(base, t, material, texture) {
        for (let z = 0; z < t.grid_length; z++) {
            for (let x = 0; x < t.grid_width; x++) {
                const y = sample_terrain_height(t, x, z);
                const px = -BASE_WIDTH + x * t.cell_width + t.cell_width / 2;
                const pz = -BASE_LENGTH + z * t.cell_length + t.cell_length / 2;

                const hill = box([px, y / 2 - 5, pz], [t.cell_width, y + 1, t.cell_length], material, texture);
                hill.material.textureScale = [t.cell_width / 4.0, (y + 1) / 8.0];
                add_children(base, hill);
            }
        }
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
        return { x, y: terrain_height_at(t, x, z) + 1.5, z };
    }

    function select_spawn_platform() {
        const MIN_REFUEL_DIST = 15;
        const MIN_PLATFORM_SPACING = 8;
        const EDGE_MARGIN = 10;
        const platforms = state.level.platforms;
        const farFromRefuel = loc => Math.hypot(loc.x - REFUEL_X, loc.z - REFUEL_Z) >= MIN_REFUEL_DIST;

        const valid = platforms.filter(platform => {
            const loc = platform.platformLocation;
            if (!farFromRefuel(loc)) return false;
            return !platforms.some(other => other !== platform &&
                Math.hypot(loc.x - other.platformLocation.x, loc.z - other.platformLocation.z) < MIN_PLATFORM_SPACING);
        });

        if (valid.length === 0) {
            return platforms.find(p => farFromRefuel(p.platformLocation)) || platforms[0];
        }

        const interior = valid.filter(p => {
            const loc = p.platformLocation;
            return Math.abs(loc.x) <= BASE_WIDTH - EDGE_MARGIN && Math.abs(loc.z) <= BASE_LENGTH - EDGE_MARGIN;
        });
        const candidates = interior.length > 0 ? interior : valid;
        return candidates[Math.floor(Math.random() * candidates.length)];
    }

    function create_refuel_tower(base, t) {
        const terrainHeight = terrain_height_at(t, REFUEL_X, REFUEL_Z);
        const towerHeight = 3;
        const baseY = terrainHeight - 5 + terrainHeight / 2;

        const tower = box([REFUEL_X, baseY + towerHeight / 2 + 0.5, REFUEL_Z], [4.2, towerHeight, 4.2], metal_blue_material);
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

            const terrainHeight = terrain_height_at(t, point.x, point.z);
            const towerHeight = 4 + Math.random() * 10;
            const baseY = terrainHeight - 5 + terrainHeight / 2;
            const y = baseY + towerHeight / 2 + 0.5;

            const tower = box([point.x, y, point.z], [3.0, towerHeight, 3.0], metal_red_material, textures.red_brick);
            tower.material.textureScale = [1.0, towerHeight / 2.0];
            add_platform(base, tower, { x: point.x, y, z: point.z, h: towerHeight });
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

            const terrainHeight = terrain_height_at(t, point.x, point.z);
            const offset = 8 + Math.random() * 20;
            const y = terrainHeight - 5 + terrainHeight / 2 + offset;
            const h = 1.5 + Math.random() * 3;

            const ledge = box([point.x, y, point.z], [4.0, 1.0, 4.0], blue_material);
            ledge.material.textureScale = [1.0, 1.0 / 2.0];
            add_platform(base, ledge, { x: point.x, y, z: point.z, h });
        }
    }

    // floating-platform levels (lava sea, spiral)

    function generate_lava_sea_level() {
        const base = create_level_root();

        add_children(base, box([0.0, -10.0, 0.0], [200.0, 1.0, 200.0], lava_material, textures.lava));
        state.level.deathY = -8;

        const spawnX = 0, spawnZ = -30, spawnY = 5;
        const spawnPlatform = box([spawnX, spawnY, spawnZ], [6.0, 1.0, 6.0], metal_gray_material);
        spawnPlatform.platformLocation = { x: spawnX, y: spawnY + 0.5, z: spawnZ, h: 1 };
        add_children(base, spawnPlatform);
        state.level.spawn_position = { x: spawnX, y: spawnY + 1.5, z: spawnZ };

        const refuelX = 25, refuelZ = 25, refuelY = 8;
        add_platform(base,
            box([refuelX, refuelY, refuelZ], [5.0, 1.0, 5.0], metal_blue_material),
            { x: refuelX, y: refuelY + 0.5, z: refuelZ, h: 1 },
            true);

        const bounds = {
            xmin: -BASE_WIDTH + 10, xmax: BASE_WIDTH - 10,
            ymin: 0, ymax: 0,
            zmin: -BASE_LENGTH + 10, zmax: BASE_LENGTH - 10
        };

        for (const point of get_spaced_points(bounds, 40, 40, 15, false)) {
            if (Math.hypot(point.x - spawnX, point.z - spawnZ) < 15) continue;
            if (Math.hypot(point.x - refuelX, point.z - refuelZ) < 12) continue;

            const y = 3 + Math.random() * 15;
            add_platform(base,
                box([point.x, y, point.z], [4.0, 1.0, 4.0], metal_gray_material),
                { x: point.x, y, z: point.z, h: 1 });
        }

        add_goal_arrow(base);
        return base;
    }

    function generate_spiral_staircase_level() {
        const base = create_level_root();

        const tower_height = 120.0;
        const platform_radius = 22.0;
        const num_platforms = 15;
        const vertical_step = tower_height / num_platforms;

        const spawnY = 3.0;
        const spawnPlatform = box([0, spawnY, -18], [6, 1, 6], metal_gray_material);
        spawnPlatform.platformLocation = { x: 0, y: spawnY + 0.5, z: -18, h: 1 };
        add_children(base, spawnPlatform);
        state.level.spawn_position = { x: 0, y: spawnY + 1.5, z: -18 };

        const refuelY = tower_height * 0.45;
        add_platform(base,
            box([0, refuelY, platform_radius], [6, 1, 6], metal_blue_material),
            { x: 0, y: refuelY + 0.5, z: platform_radius, h: 1 },
            true);

        for (let i = 0; i < num_platforms; i++) {
            const angle = i * 0.5;
            const x = Math.cos(angle) * platform_radius;
            const z = Math.sin(angle) * platform_radius;
            const y = 3 + i * vertical_step;

            const step = box([x, y, z], [5.0, 1.0, 3.0], metal_red_material, null, [0, angle + Math.PI / 2, 0]);
            step.material.textureScale = [1.0, 1.0];
            add_platform(base, step, { x, y, z, h: 1 });
        }

        state.level.deathY = -20;

        add_goal_arrow(base);
        return base;
    }

    function create_level_root() {
        return create_model_node();
    }

    // goal arrow & passengers

    function add_goal_arrow(base) {
        const platforms = state.level.platforms;
        if (platforms.length === 0) return;

        const pickup = platforms[Math.floor(Math.random() * platforms.length)];
        pickup.isPickupPlatform = true;
        state.level.currentPickupPlatform = pickup;

        const loc = pickup.platformLocation;
        const tail = box([loc.x, top_of(pickup) + ARROW_OFFSET_Y, loc.z], [0.4, 2.0, 0.4], goal_arrow_green_material);
        const head = create_model_node({
            position: [0.0, -1.5, 0.0],
            rotation: [-Math.PI / 2, 0, 0],
            scale: [2.0, 2.0, 0.5],
            shape: shapes.cone,
            material: goal_arrow_green_material,
        });
        tail.isGoalArrow = true;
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
    }

    function point_goal_arrow_at(platform, material) {
        const arrow = state.level.goalArrow;
        const loc = platform.platformLocation;
        arrow.local = mat4Translate(mat4Identity(), [loc.x, top_of(platform) + ARROW_OFFSET_Y, loc.z]);
        arrow.material = material;
        arrow.children[0].material = material;
    }

    function get_random_dropoff_platform(pickupPlatform) {
        const candidates = state.level.platforms.filter(p => !p.isRefuelStation && p !== pickupPlatform);
        if (candidates.length < 2) return candidates[0] || null;

        const dropoff = candidates[Math.floor(Math.random() * candidates.length)];
        if (pickupPlatform) pickupPlatform.isPickupPlatform = false;
        dropoff.isDropoffPlatform = true;
        state.level.currentDropoffPlatform = dropoff;
        return dropoff;
    }

    function set_goal_arrow_target(platform) {
        point_goal_arrow_at(platform, goal_arrow_yellow_material);
    }

    function setup_next_passenger() {
        const lvl = state.level;
        if (lvl.currentDropoffPlatform) lvl.currentDropoffPlatform.isDropoffPlatform = false;

        const candidates = lvl.platforms.filter(p => !p.isRefuelStation && p !== lvl.currentDropoffPlatform);
        if (candidates.length === 0) return;

        const pickup = candidates[Math.floor(Math.random() * candidates.length)];
        pickup.isPickupPlatform = true;
        lvl.currentPickupPlatform = pickup;
        lvl.currentDropoffPlatform = null;

        point_goal_arrow_at(pickup, goal_arrow_green_material);
    }

    // weather & lights

    function update_lights() {
        const weather = state.weather.config;
        state.lights.color1 = [...weather.light1];
        state.lights.color2 = [...weather.light2];

        if (state.weather.current === "storm" && Math.random() < 0.02) {
            state.lights.color1 = [1.0, 1.0, 1.2];
            state.lights.color2 = [0.8, 0.8, 1.0];
        }
    }

    function set_random_weather() {
        const type = WEATHER_LIST[Math.floor(Math.random() * WEATHER_LIST.length)];
        state.weather.current = type;
        state.weather.config = WEATHER_TYPES[type];
        update_lights();
    }

    function regenerate_level() {
        state.level = empty_level();
        set_random_weather();

        const base = generate_level();
        state.taxi = build_taxi(state.level.spawn_position);
        add_children(base, state.taxi);
        state.root = base;

        return state.level.spawn_position;
    }

    update_lights();

    return {
        state,
        update_lights,
        regenerate_level,
        get_random_dropoff_platform,
        set_goal_arrow_target,
        setup_next_passenger,
        set_random_weather,
        get_weather_sky_color: () => state.weather.config.skyColor,
        get_weather_name: () => state.weather.config.name,
        get_rain_intensity: () => state.weather.config.rain,
        get_snow_intensity: () => state.weather.config.snow,
    };
}
