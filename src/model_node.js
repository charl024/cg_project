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
    let local = mat4Translate(mat4Identity(), position);
    local = mat4RotateX(local, rotation[0]);
    local = mat4RotateY(local, rotation[1]);
    local = mat4RotateZ(local, rotation[2]);

    return {
        local,
        dynamic: mat4Scale(mat4Identity(), scale),
        world: mat4Identity(),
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

function add_children(parent, child) {
    parent.children.push(child);
}

function walk_update(node, parent_world) {
    if (node.wtransform_cb) {
        node.dynamic = node.wtransform_cb(node.dynamic);
    }
    node.world = multiplyMat4(multiplyMat4(parent_world, node.local), node.dynamic);
    update_world_obb(node);

    for (const child of node.children) {
        walk_update(child, node.world);
    }
}

function walk_draw(node, uniforms) {
    if (node.shape) {
        node.shape.draw(uniforms, node.material, node.texture, node.world);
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

function collect_nodes(node, out = []) {
    out.push(node);
    for (const child of node.children) {
        collect_nodes(child, out);
    }
    return out;
}

function is_child_of(node, parent) {
    return parent.children.some(child => child === node || is_child_of(node, child));
}

// Returns the shaped nodes (other than the taxi and goal arrow) the taxi currently overlaps.
function check_taxi_collisions(taxi, root) {
    const collisions = [];
    for (const node of collect_nodes(root)) {
        if (node === taxi || node.isGoalArrow || !node.shape || is_child_of(node, taxi)) continue;
        if (!oriented_bounding_box_intersection(taxi, node)) continue;

        const { center, halfsize } = node.world_bounding;
        collisions.push({
            node,
            center,
            min: center.map((c, i) => c - halfsize[i]),
            max: center.map((c, i) => c + halfsize[i])
        });
    }
    return collisions;
}
