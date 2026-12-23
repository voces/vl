// Small vector objects in a loop. See main.vl.
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const scale = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

function main() {
  const n = 100_000_000;
  let pos = { x: 0, y: 0, z: 0 };
  let vel = { x: 1, y: 2, z: 3 };
  let sum = 0;
  for (let i = 0; i < n; i++) {
    pos = add(scale(pos, 0.5), vel);
    vel = { x: vel.y, y: vel.z, z: vel.x };
    sum = sum * 0.5 + dot(cross(pos, vel), add(pos, scale(vel, 2)));
    sum = sum + pos.x;
  }
  console.log(pos.x + pos.y + pos.z);
  console.log(sum);
}
main();
