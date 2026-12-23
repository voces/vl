// Small vector structs in a loop. See main.vl.
use std::ops::{Add, Mul};

#[derive(Clone, Copy)]
struct Vec3 {
    x: f64,
    y: f64,
    z: f64,
}

impl Add for Vec3 {
    type Output = Vec3;
    fn add(self, o: Vec3) -> Vec3 {
        Vec3 { x: self.x + o.x, y: self.y + o.y, z: self.z + o.z }
    }
}

impl Mul<f64> for Vec3 {
    type Output = Vec3;
    fn mul(self, k: f64) -> Vec3 {
        Vec3 { x: self.x * k, y: self.y * k, z: self.z * k }
    }
}

fn dot(a: Vec3, b: Vec3) -> f64 {
    a.x * b.x + a.y * b.y + a.z * b.z
}

fn cross(a: Vec3, b: Vec3) -> Vec3 {
    Vec3 {
        x: a.y * b.z - a.z * b.y,
        y: a.z * b.x - a.x * b.z,
        z: a.x * b.y - a.y * b.x,
    }
}

fn main() {
    let n = 100_000_000;
    let mut pos = Vec3 { x: 0.0, y: 0.0, z: 0.0 };
    let mut vel = Vec3 { x: 1.0, y: 2.0, z: 3.0 };
    let mut sum = 0.0;
    for _ in 0..n {
        pos = pos * 0.5 + vel;
        vel = Vec3 { x: vel.y, y: vel.z, z: vel.x };
        sum = sum * 0.5 + dot(cross(pos, vel), pos + vel * 2.0);
        sum = sum + pos.x;
    }
    println!("{}", pos.x + pos.y + pos.z);
    println!("{}", sum);
}
