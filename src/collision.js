// Separating-axis test between two oriented bounding boxes (node.world_bounding).
function oriented_bounding_box_intersection(a, b) {
    const eps = 1e-6;
    const A = a.world_bounding;
    const B = b.world_bounding;
    const Ah = A.halfsize;
    const Bh = B.halfsize;

    const T = [
        B.center[0] - A.center[0],
        B.center[1] - A.center[1],
        B.center[2] - A.center[2]
    ];
    const t = A.axes.map(axis => dot(T, axis));

    const R = A.axes.map(ai => B.axes.map(bj => dot(ai, bj)));
    const AbsR = R.map(row => row.map(v => Math.abs(v) + eps));

    // A's face axes
    for (let i = 0; i < 3; i++) {
        const rb = Bh[0] * AbsR[i][0] + Bh[1] * AbsR[i][1] + Bh[2] * AbsR[i][2];
        if (Math.abs(t[i]) > Ah[i] + rb) return false;
    }

    // B's face axes
    for (let j = 0; j < 3; j++) {
        const ra = Ah[0] * AbsR[0][j] + Ah[1] * AbsR[1][j] + Ah[2] * AbsR[2][j];
        if (Math.abs(dot(T, B.axes[j])) > ra + Bh[j]) return false;
    }

    // edge cross products
    for (let i = 0; i < 3; i++) {
        const i1 = (i + 1) % 3;
        const i2 = (i + 2) % 3;
        for (let j = 0; j < 3; j++) {
            const j1 = (j + 1) % 3;
            const j2 = (j + 2) % 3;
            const ra = Ah[i1] * AbsR[i2][j] + Ah[i2] * AbsR[i1][j];
            const rb = Bh[j1] * AbsR[i][j2] + Bh[j2] * AbsR[i][j1];
            if (Math.abs(t[i1] * R[i2][j] - t[i2] * R[i1][j]) > ra + rb) return false;
        }
    }

    return true;
}
