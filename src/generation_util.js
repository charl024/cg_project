// Poisson-disc sampling (Bridson). In 2D mode points lie in the xz-plane with y = 0.
function get_spaced_points(bounds, min_spacing, attempts = 30, max_points, is3D = true) {
    const { xmin, xmax, ymin, ymax, zmin, zmax } = bounds;
    const cell_size = min_spacing / Math.sqrt(is3D ? 3 : 2);

    const W = Math.ceil((xmax - xmin) / cell_size);
    const H = is3D ? Math.ceil((ymax - ymin) / cell_size) : 1;
    const L = Math.ceil((zmax - zmin) / cell_size);
    const grid = new Array(W * H * L).fill(-1);

    const cell_of = p => [
        Math.floor((p.x - xmin) / cell_size),
        is3D ? Math.floor((p.y - ymin) / cell_size) : 0,
        Math.floor((p.z - zmin) / cell_size)
    ];
    const grid_index = (x, y, z) => z * W * H + y * W + x;

    const first = is3D
        ? {
            x: Math.random() * (xmax - xmin) + xmin,
            y: Math.random() * (ymax - ymin) + ymin,
            z: Math.random() * (zmax - zmin) + zmin
        }
        : {
            x: Math.random() * (xmax - xmin) + xmin,
            y: 0,
            z: Math.random() * (zmax - zmin) + zmin
        };

    const points = [first];
    const active = [0];
    grid[grid_index(...cell_of(first))] = 0;

    const in_bounds = p =>
        p.x >= xmin && p.x <= xmax &&
        p.z >= zmin && p.z <= zmax &&
        (!is3D || (p.y >= ymin && p.y <= ymax));

    const far_enough = p => {
        const [gx, gy, gz] = cell_of(p);
        const dy_range = is3D ? 1 : 0;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -dy_range; dy <= dy_range; dy++) {
                for (let dz = -1; dz <= 1; dz++) {
                    const nx = gx + dx, ny = gy + dy, nz = gz + dz;
                    if (nx < 0 || ny < 0 || nz < 0 || nx >= W || ny >= H || nz >= L) continue;

                    const idx = grid[grid_index(nx, ny, nz)];
                    if (idx === -1) continue;

                    const other = points[idx];
                    const ddx = p.x - other.x;
                    const ddy = is3D ? p.y - other.y : 0;
                    const ddz = p.z - other.z;
                    if (ddx * ddx + ddy * ddy + ddz * ddz < min_spacing * min_spacing) return false;
                }
            }
        }
        return true;
    };

    while (active.length !== 0 && points.length < max_points) {
        const rand_idx = Math.floor(Math.random() * active.length);
        const point = points[active[rand_idx]];
        let found = false;

        for (let i = 0; i < attempts; i++) {
            const q = is3D
                ? random_point_in_annulus_3d(point, min_spacing, 2 * min_spacing)
                : random_point_in_annulus_2d(point, min_spacing, 2 * min_spacing);

            if (!in_bounds(q) || !far_enough(q)) continue;

            active.push(points.length);
            grid[grid_index(...cell_of(q))] = points.length;
            points.push(q);
            found = true;
            break;
        }

        if (!found) active.splice(rand_idx, 1);
    }

    return points;
}

function random_point_in_annulus_2d(p, r_min, r_max) {
    const radius = Math.random() * (r_max - r_min) + r_min;
    const theta = Math.random() * 2 * Math.PI;
    return {
        x: p.x + Math.cos(theta) * radius,
        y: 0,
        z: p.z + Math.sin(theta) * radius
    };
}

function random_point_in_annulus_3d(p, r_min, r_max) {
    const radius = Math.random() * (r_max - r_min) + r_min;
    const theta = Math.random() * 2 * Math.PI;
    const phi = Math.acos(Math.random() * 2 - 1);
    return {
        x: p.x + Math.sin(phi) * Math.cos(theta) * radius,
        y: p.y + Math.sin(phi) * Math.sin(theta) * radius,
        z: p.z + Math.cos(phi) * radius
    };
}

// 2D Perlin noise; call reseed_perlin() for a new noise field.
function shuffled_permutation() {
    const permutation = [];
    for (let i = 0; i < 256; i++) permutation.push(i);

    // Fisher-Yates
    for (let e = permutation.length - 1; e > 0; e--) {
        const index = Math.floor(Math.random() * (e + 1));
        [permutation[e], permutation[index]] = [permutation[index], permutation[e]];
    }

    return permutation.concat(permutation);
}

let perm = shuffled_permutation();

function reseed_perlin() {
    perm = shuffled_permutation();
}

function perlin_noise(input_x, input_y) {
    const x = Math.floor(input_x) & 255;
    const y = Math.floor(input_y) & 255;
    const xf = input_x - Math.floor(input_x);
    const yf = input_y - Math.floor(input_y);

    const d_tr = dot2([xf - 1.0, yf - 1.0], gradient2(perm[perm[x + 1] + y + 1]));
    const d_tl = dot2([xf, yf - 1.0], gradient2(perm[perm[x] + y + 1]));
    const d_br = dot2([xf - 1.0, yf], gradient2(perm[perm[x + 1] + y]));
    const d_bl = dot2([xf, yf], gradient2(perm[perm[x] + y]));

    const u = fade(xf);
    const v = fade(yf);
    return lerp(v, lerp(u, d_bl, d_br), lerp(u, d_tl, d_tr));
}

function dot2(a, b) {
    return a[0] * b[0] + a[1] * b[1];
}

function fade(t) {
    return ((6 * t - 15) * t + 10) * t * t * t;
}

function lerp(t, a, b) {
    return a + t * (b - a);
}

function gradient2(v) {
    switch (v & 3) {
        case 0: return [1.0, 1.0];
        case 1: return [-1.0, 1.0];
        case 2: return [-1.0, -1.0];
        default: return [1.0, -1.0];
    }
}
