// Column-major 4x4 matrix helpers.

function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    const nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}

function mat4Identity() {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

function mat4Translate(m, [x, y, z]) {
    const r = new Float32Array(m);
    r[12] = m[0] * x + m[4] * y + m[8] * z + m[12];
    r[13] = m[1] * x + m[5] * y + m[9] * z + m[13];
    r[14] = m[2] * x + m[6] * y + m[10] * z + m[14];
    r[15] = m[3] * x + m[7] * y + m[11] * z + m[15];
    return r;
}

function mat4RotateX(m, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const r = new Float32Array(m);
    for (let i = 0; i < 4; i++) {
        const y = m[4 + i];
        const z = m[8 + i];
        r[4 + i] = y * c + z * s;
        r[8 + i] = z * c - y * s;
    }
    return r;
}

function mat4RotateY(m, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const r = new Float32Array(m);
    for (let i = 0; i < 4; i++) {
        const x = m[i];
        const z = m[8 + i];
        r[i] = x * c - z * s;
        r[8 + i] = x * s + z * c;
    }
    return r;
}

function mat4RotateZ(m, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return multiplyMat4(m, new Float32Array([
        c, s, 0, 0,
        -s, c, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1
    ]));
}

function multiplyMat4(a, b) {
    const r = new Float32Array(16);
    for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
            let sum = 0;
            for (let k = 0; k < 4; k++) sum += a[k * 4 + i] * b[j * 4 + k];
            r[j * 4 + i] = sum;
        }
    }
    return r;
}

function mat4Scale(m, [sx, sy, sz]) {
    const r = [...m];
    for (let i = 0; i < 4; i++) {
        r[i] *= sx;
        r[4 + i] *= sy;
        r[8 + i] *= sz;
    }
    return r;
}

function multiplyMat4Vec(m, v) {
    return [0, 1, 2, 3].map(i => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2] + m[12 + i] * v[3]);
}

function vec3Magnitude(v) {
    return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
}

function norm(v) {
    const len = vec3Magnitude(v);
    return [v[0] / len, v[1] / len, v[2] / len];
}

function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// Inverse-transpose of the upper 3x3 of a 4x4 (column-major mat3), for transforming normals.
// Uses (A^-1)^T = [c1 x c2, c2 x c0, c0 x c1] / det(A) for A with columns c0, c1, c2.
function normal_matrix(m) {
    const c0 = [m[0], m[1], m[2]];
    const c1 = [m[4], m[5], m[6]];
    const c2 = [m[8], m[9], m[10]];
    const n0 = cross(c1, c2);
    const det = dot(c0, n0);
    if (Math.abs(det) < 1e-12) return new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const n1 = cross(c2, c0);
    const n2 = cross(c0, c1);
    return new Float32Array([...n0, ...n1, ...n2].map(v => v / det));
}
