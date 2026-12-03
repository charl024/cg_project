// Scene graph node. world = parent.world * local * dynamic.
//   local:   placement (position + rotation)
//   dynamic: scale / animation; wtransform_cb may replace it on each update
function create_model_node({
    position = [0, 0, 0],
    rotation = [0, 0, 0],
    scale = [1, 1, 1],
    shape = null,
    material = null,
    texture = null,
} = {}) {
    return {
        local: placement_matrix(position, rotation),
        rotation,
        dynamic: mat4Scale(mat4Identity(), scale),
        world: mat4Identity(),
        normalMatrix: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
        wtransform_cb: null,
        children: [],
        shape,
        material,
        texture,
        bounding: { min: [-1, -1, -1], max: [1, 1, 1] },
        world_bounding: {
            center: [0, 0, 0],
            axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
            halfsize: [1, 1, 1]
        },
    };
}

function placement_matrix(position, rotation) {
    let m = mat4Translate(mat4Identity(), position);
    m = mat4RotateX(m, rotation[0]);
    m = mat4RotateY(m, rotation[1]);
    return mat4RotateZ(m, rotation[2]);
}

// Moves a node (keeping its rotation); also updates node.center when it has one.
function set_node_position(node, position) {
    node.local = placement_matrix(position, node.rotation);
    if (node.center) {
        node.center[0] = position[0];
        node.center[1] = position[1];
        node.center[2] = position[2];
    }
}

function add_children(parent, child) {
    parent.children.push(child);
}

function walk_update(node, parent_world) {
    if (node.wtransform_cb) {
        node.dynamic = node.wtransform_cb(node.dynamic);
    }
    node.world = multiplyMat4(multiplyMat4(parent_world, node.local), node.dynamic);
    if (node.shape) node.normalMatrix = normal_matrix(node.world);
    update_world_obb(node);

    for (const child of node.children) {
        walk_update(child, node.world);
    }
}

function walk_draw(node, uniforms) {
    if (node.hidden) return;
    if (node.shape) {
        node.shape.draw(uniforms, node.material, node.texture, node.world, node.normalMatrix, node.emissive, node.opacity);
    }
    for (const child of node.children) {
        walk_draw(child, uniforms);
    }
}

function update_world_obb(node) {
    const b = node.bounding;
    const w = node.world_bounding;
    const M = node.world;

    const local_center = [0, 1, 2].map(i => (b.min[i] + b.max[i]) * 0.5);
    const half = [0, 1, 2].map(i => (b.max[i] - b.min[i]) * 0.5);

    const c = multiplyMat4Vec(M, [...local_center, 1]);
    w.center = [c[0], c[1], c[2]];

    const axes = [
        [M[0], M[1], M[2]],
        [M[4], M[5], M[6]],
        [M[8], M[9], M[10]]
    ];
    w.axes = axes.map(norm);
    w.halfsize = axes.map((axis, i) => half[i] * vec3Magnitude(axis));
}

// Highest collider whose top is at or below maxY and whose footprint contains (x, z).
// Boxes are only ever rotated about y, so the footprint test uses their two horizontal axes.
function surface_below(colliders, x, z, maxY) {
    let best = null;
    let bestTop = -Infinity;
    for (const node of colliders) {
        const { center, axes, halfsize } = node.world_bounding;
        const top = center[1] + halfsize[1];
        if (top > maxY || top <= bestTop) continue;

        const dx = x - center[0];
        const dz = z - center[2];
        if (Math.abs(dx * axes[0][0] + dz * axes[0][2]) > halfsize[0]) continue;
        if (Math.abs(dx * axes[2][0] + dz * axes[2][2]) > halfsize[2]) continue;

        best = node;
        bestTop = top;
    }
    return best && { node: best, top: bestTop };
}

function collect_nodes(node, out = []) {
    out.push(node);
    for (const child of node.children) {
        collect_nodes(child, out);
    }
    return out;
}

// Returns the colliders the taxi currently overlaps. A bounding-sphere test skips far-away nodes.
function check_taxi_collisions(taxi, colliders) {
    const t = taxi.world_bounding;
    const taxiRadius = vec3Magnitude(t.halfsize);
    const collisions = [];

    for (const node of colliders) {
        const { center, halfsize } = node.world_bounding;
        const dist = vec3Magnitude([center[0] - t.center[0], center[1] - t.center[1], center[2] - t.center[2]]);
        if (dist > taxiRadius + vec3Magnitude(halfsize)) continue;
        if (!oriented_bounding_box_intersection(taxi, node)) continue;

        collisions.push({
            node,
            center,
            min: center.map((c, i) => c - halfsize[i]),
            max: center.map((c, i) => c + halfsize[i])
        });
    }
    return collisions;
}
