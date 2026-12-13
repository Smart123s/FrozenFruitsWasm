/* Frozen Fruits 1.4.1 native browser reconstruction. No x86 interpreter. */
#define W 24
#define H 20
#define N (W * H)
#define TW 33
#define TH 30
#define MAXE 480
#define MAX_QUADS 1600
#define EXPORT __attribute__((visibility("default")))
typedef unsigned char u8;
typedef unsigned int u32;
/* 39 original rooms plus one custom room (40) written by the level editor. */
#define CUSTOM_ROOM 40
static u8 levels[40 * 481], map[N], solved[35], portal_seed[N];
static const int order[39] = {1,  2,  3,  4,  14, 15, 16, 17, 18, 11,
                              12, 13, 5,  6,  7,  8,  9,  10, 19, 20,
                              21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
                              31, 32, 33, 34, 35, 36, 37, 38, 39};
static const int tubex[35] = {12, 13, 15, 16, 18, 6,  7,  8,  3,  4,  5, 6,
                              4,  5,  14, 15, 17, 18, 19, 20, 21, 22, 3, 4,
                              5,  6,  7,  8,  14, 15, 16, 17, 19, 20, 21};
static const int tubey[35] = {3, 3, 3, 3, 3, 8, 8, 8, 16, 16, 16, 16,
                              4, 4, 5, 5, 6, 5, 4, 3, 2,  1,  2,  2,
                              2, 2, 2, 2, 3, 3, 3, 3, 3,  3,  3};
static const int gates[7] = {3, 5, 10, 18, 24, 32, 35};
typedef struct {
  float x, y, px, py, vx, vy, t, originx, originy;
  int kind, alive, dir, group;
} Enemy;
typedef struct {
  float x, y, px, py, vx, vy, t, gravity;
  int tile, sx, sy, w, h;
} Particle;
typedef struct {
  int tx, ty, tile;
} BallHit;
enum { LEFT, RIGHT, BOTTOM, TOP, BALL_SIDES };
static const int ball_dir[BALL_SIDES] = {-1, 1, 1, -1};
static Enemy e[MAXE];
static Particle p[160];
static int ec, pc, room, hub, retx, rety, colour, bomb, fruits, status, events,
    background, ice, invuln, practice, saveflag, custom;
/* Original 407080: 3=wait for release, 2=wait for press,
   1=wait for release, 0=running. All fresh loads start in state 3. */
static int startwait;
/* Debug cheats. They live in linear memory so RAM save states keep them. */
static int noclip, invincible, freeze_enemies;
static int oldswitch = -1, hitice, bombcolour;
static int entering_tube = -1;
static int bounce_tile, bounce_pan;
static float bombclock, winx, winy, tube_time;
static float x, y, prev_x, prev_y, vx, vy, delay, clockt, iceSpeed, steerLock,
    noSteer, analog_steer;
static u32 rng = 937;
static float ab(float a) { return a < 0 ? -a : a; }
static float clamp(float a, float l, float h) {
  return a < l ? l : a > h ? h : a;
}
static int fl(float a) {
  int n = (int)a;
  return a < n ? n - 1 : n;
}
static int between(int a, int l, int h) { return a >= l && a <= h; }
static u32 randn(void) {
  rng = rng * 1664525u + 1013904223u;
  return rng;
}
static int countstars(void) {
  int s = 0;
  for (int i = 0; i < 35; i++)
    s += solved[i] != 0;
  return s;
}
static int get(int tx, int ty) {
  if (tx < 0 || tx >= W || ty < 0 || ty >= H)
    return 7;
  return map[ty * W + tx];
}
static int pass(int t) {
  return t == 34 || t == 83 || t == 84 || t == 58 || between(t, 46, 55) ||
         t == 81 || t == 82;
}
static int solid(int tx, int ty) { return !pass(get(tx, ty)); }
static int isfruit(int t) { return between(t, 21, 27); }
static int room_hub(int n) { return n < 12 ? 1 : n < 22 ? 2 : 3; }
static int tubeid(int tx, int ty) {
  int lo = room == 1   ? 0
           : room == 2 ? 12
           : room == 3 ? 22
                       : 35,
      hi = room == 1   ? 12
           : room == 2 ? 22
           : room == 3 ? 35
                       : 35;
  for (int i = lo; i < hi; i++)
    if (tubex[i] - 1 == tx && tubey[i] - 1 == ty)
      return i;
  return -1;
}
static void put(int tx, int ty, int t) {
  if (tx >= 0 && tx < W && ty >= 0 && ty < H)
    map[ty * W + tx] = t;
}
/* The original normalized timestep is elapsed milliseconds / 15.
   Recovered from 40306e-403240, 4047b0-404908 and 4034d5-403554. */
#define UNIT (1000.f / 15.f)
static int tube_frame(void) { return (int)(tube_time * UNIT / 3.f); }
static void fragment(float px, float py, int tile, int sx, int sy, int w, int h,
                     float dx, float dy, float g) {
  int j = pc++ % 160;
  p[j] = (Particle){px, py, px, py, dx, dy, 1.f, g, tile, sx, sy, w, h};
}
static void particles(int tx, int ty, int tile) {
  for (int j = 0; j < 2; j++)
    for (int i = 0; i < 2; i++)
      fragment(tx * TW + i * 15, ty * TH + j * 15, tile, i * 17, j * 15, 16, 15,
               i ? 1.f : -1.f, j ? -2.f : -3.f, j ? .3f : .2f);
}
static void ball_fragments(void) {
  int tile = ice ? 41 : 35 + (bomb ? bombcolour : colour);
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++)
      fragment(x - 10 + 5 * (i + 1), y - 10 + 5 * (j + 1), tile, 2 + 5 * i,
               2 + 5 * j, 5, 5, i - 1.f, j - 4.f, .2f);
}

static void smash(int tx, int ty) {
  int t = get(tx, ty);
  if (isfruit(t)) {
    fruits--;
    events |= 2;
    if (!fruits) {
      winx = tx * TW + 16.5f;
      winy = ty * TH + 15;
    }
  }
  particles(tx, ty, t);
  put(tx, ty, room <= 3 ? 83 : 34);
  events |= (t == 59 ? 512 : 256);
}
static void spawn(int tx, int ty, int c) {
  x = prev_x = tx * TW + 10.f;
  y = prev_y = ty * TH + 9.f;
  colour = c;
  vx = 0;
  vy = 1;
  iceSpeed = UNIT;
  steerLock = noSteer = 0;
}
static void load(int r, int sx, int sy) {
  if (r < 1 || r > CUSTOM_ROOM || (r == CUSTOM_ROOM && !custom))
    return;
  room = r;
  startwait = 3;
  entering_tube = -1;
  ec = 0;
  pc = 0;
  for (int i = 0; i < 160; i++)
    p[i].t = 0;
  status = 0;
  delay = 0;
  ice = 0;
  bomb = 0;
  bombcolour = 0;
  bombclock = 0;
  fruits = 0;
  invuln = 0;
  oldswitch = -1;
  clockt = 0;
  int off = r == CUSTOM_ROOM ? 39 * 481 : (order[r - 1] - 1) * 481;
  background = levels[off + 480] & 15;
  int spawn_at = -1, spawn_colour = 1, first_empty = -1;
  for (int i = 0; i < N; i++) {
    int t = levels[off + i];
    map[i] = t;
    if (t == 34 && first_empty < 0)
      first_empty = i;
    if (isfruit(t))
      fruits++;
    if (between(t, 46, 50))
      portal_seed[i] = (u8)(randn() % 30);
    if (between(t, 35, 40)) {
      spawn_at = i;
      spawn_colour = t - 35;
      map[i] = 34;
    }
    if (t == 42 || t == 44 || t == 58 || between(t, 73, 77)) {
      Enemy *a = &e[ec++];
      *a = (Enemy){.x = i % W * TW + 16.5f,
                   .y = i / W * TH + 15,
                   .px = i % W * TW + 16.5f,
                   .py = i / W * TH + 15,
                   .originx = i % W * TW + 16.5f,
                   .originy = i / W * TH + 15,
                   .kind = t,
                   .alive = 1,
                   .dir = 1};
      if (t == 42 || t == 44) {
        a->vx = t == 42 ? UNIT : -UNIT;
        map[i] = 34;
      }
      if (t == 58) {
        a->dir = 3;
        a->vx = a->x;
        a->vy = a->y - TH;
      }
      if (between(t, 73, 77)) {
        a->dir = t - 73;
        a->vx = a->x;
        a->vy = a->y;
        map[i] = 34;
      }
    }
  }
  if (r <= 4) {
    hub = r;
    if (sx < 0) {
      sx = r == 1 ? 10 : 1;
      sy = r == 1 ? 17 : r == 2 ? 17 : r == 3 ? 12 : 17;
    }
    spawn(sx, sy, 1);
    if (r <= 3 && !pass(get(sx, sy)))
      put(sx, sy, 83);
    for (int i = 0; i < 35; i++) {
      int tx = tubex[i] - 1, ty = tubey[i] - 1;
      if (tubeid(tx, ty) == i)
        put(tx, ty, solved[i] ? 102 : 101);
    }
  } else {
    if (spawn_at < 0)
      spawn_at = first_empty >= 0 ? first_empty : W + 1;
    spawn(spawn_at % W, spawn_at / W, spawn_colour);
  }
  events |= 32;
}
static void die(void) {
  if (status || room <= 4 || invincible)
    return;
  ball_fragments();
  status = 1;
  delay = 80.f / UNIT;
  events |= 8;
}
static void complete(void) {
  if (status || room <= 4 || fruits > 0)
    return;
  status = 2;
  delay = 130.f / UNIT;
  winx = x;
  winy = y;
  events |= 16;
  if (!practice && !custom) {
    solved[room - 5] = 1;
    saveflag = 1;
  }
}
static void returnhub(void) {
  int h = hub;
  if (h < 1 || h > 3)
    h = 1;
  load(h, retx, rety);
  invuln = 40;
}
/* 405613-40571e saves the entrance coordinates; 401809-401823
   creates the return ball exactly one tile below that tube. */
/* A selector tube loads a room; only a true paired teleporter emits WOOSH
 * (40540a). */
static void enter(int n) {
  hub = room;
  retx = tubex[n] - 1;
  rety = tubey[n];
  practice = 0;
  load(n + 5, -1, -1);
}
/* The originals sample the ball's centre after resolving tile impacts. */
static void teleport(int tile) {
  if (!between(tile, 46, 50))
    return;
  for (int i = 0; i < N; i++)
    if (map[i] == tile + 5) {
      x = prev_x = i % W * TW + 17.f;
      y = prev_y = i / W * TH + 14.f;
      events |= 64;
      return;
    }
}
static void touch_switch(BallHit hit) {
  int tile = get(hit.tx, hit.ty), idx = hit.ty * W + hit.tx;
  if (!between(tile, 28, 33) || oldswitch == idx)
    return;
  if (bomb) {
    bomb = 0;
    smash(hit.tx, hit.ty);
  } else {
    colour = tile - 28;
    events |= 1;
  }
  oldswitch = idx;
}
static void contact(BallHit hit) {
  int tx = hit.tx, ty = hit.ty, t = get(tx, ty);
  if (between(t, 28, 33))
    return;
  if (isfruit(t)) {
    if (t == 27 || t - 21 == colour || bomb) {
      if (bomb)
        bomb = 0;
      smash(tx, ty);
      complete();
    }
    return;
  }
  if (between(t, 14, 20)) {
    /* Invincible: skulls stay intact and simply act as walls. */
    if (!invincible && (t == 14 || t - 15 == colour || bomb)) {
      smash(tx, ty);
      die();
    }
    return;
  }
  if (t == 56) {
    smash(tx, ty);
    bomb = 1;
    bombcolour = (randn() >> 16) % 6;
    bombclock = 0;
    return;
  }
  if (t == 57) {
    bomb = 0;
    hitice = 1;
    return;
  }
  if (between(t, 104, 110)) {
    if (countstars() >= gates[t - 104]) {
      for (int j = -1; j <= 1; j++) {
        put(tx, ty + j, 83);
        particles(tx, ty + j, t);
      }
      events |= 256;
    }
    return;
  }
  if (bomb && t == 13) {
    bomb = 0;
    smash(tx, ty);
    return;
  }
  if (bomb && t >= 13 && t < 83 && !pass(t))
    bomb = 0;
}
static BallHit sample_ball(int tx, int ty, int *gravity_pads) {
  int tile = tx < 0 || tx >= W || ty < 0 || ty >= H ? 0 : get(tx, ty);
  if (between(tile, 81, 82))
    *gravity_pads |= tile - 80;
  return (BallHit){tx, ty, tile};
}
/* Original ball centre (10,9) and leading edge probe offsets, 404920-404b00.
   A side probe falls back to two nearby samples when its primary tile is open. */
static BallHit collision(float a, float b, int axis, int dir, int *gravity_pads) {
  int tx = fl((a + (axis == 0 ? (dir > 0 ? 7 : -8) : (dir > 0 ? -1 : 0))) / TW),
      ty = fl((b + (axis == 1 ? (dir > 0 ? 8 : -7) : (dir > 0 ? 1 : 0))) / TH);
  BallHit hit = sample_ball(tx, ty, gravity_pads);
  if (!pass(hit.tile) || axis == 1)
    return hit;
  int xx = fl((a + (dir > 0 ? 5 : -6)) / TW), y1 = fl((b - 1) / TH),
      y2 = fl((b + 2) / TH);
  if (xx != tx || y1 != ty) {
    hit = sample_ball(xx, y1, gravity_pads);
    if (!pass(hit.tile))
      return hit;
  }
  if ((xx != tx || y2 != ty) && y2 != y1)
    hit = sample_ball(xx, y2, gravity_pads);
  return hit;
}
static int enemywall(float a, float b) { return solid(fl(a / TW), fl(b / TH)); }
static const int sxdir[4] = {1, 0, -1, 0}, sydir[4] = {0, 1, 0, -1};
static int destructible(int t) { return between(t, 13, 27) || t == 56; }
/* Blue guardian state machine, recovered from 403582-403afd. 1/2 patrol,
   3/4 fall while remembering direction, 5 trapped. Hose stays on the map.
   Destruction is sideways, never through the floor. */
static int at(float a, float b) { return get(fl(a / TW), fl(b / TH)); }
static void guardian_smash(int tile, float a, float b) {
  if (destructible(tile))
    smash(fl(a / TW), fl(b / TH));
}
static void guardian(Enemy *a, float dt) {
  float ax = a->vx, ay = a->vy, px = a->x, py = a->y;
  int d = a->dir;
  if (!(px > ax - TW && px < ax + TW && py < ay + TH)) {
    int l = at(px - 32.5f, py), r = at(px + 32.5f, py),
        b = at(px - .5f, py + TH);
    if (d == 1 || d == 2) {
      int sign = d == 1 ? 1 : -1;
      if (pass(b)) {
        d += 2;
        ax += sign * TW;
      } else {
        int front = d == 1 ? r : l, back = d == 1 ? l : r;
        if (!pass(front)) {
          /* A wall hit snaps the guardian to its patrol tile before it
             turns. Only that turn lets it strike the block behind it. */
          px = ax + sign * TW;
          d = 3 - d;
          if (!pass(back))
            d = 5;
          guardian_smash(back, px + (sign > 0 ? -32.5f : 31.5f), py);
        }
        guardian_smash(front, px + (sign > 0 ? 31.5f : -32.5f), py);
        ax += sign * TW;
      }
    } else if (d == 3 || d == 4) {
      if (!pass(b)) {
        d -= 2;
        py = ay + TH;
        ax += (d == 1 ? -TW : TW);
      }
      if (!pass(b) && py - 15 >= 539) {
        particles(fl(px / TW), fl(py / TH), 65 + ((int)(a->t * UNIT / 3) % 7));
        events |= 4;
        px = ax = a->originx;
        py = a->originy;
        ay = a->originy - 2 * TH;
        a->t = 0;
        d = 3;
      }
      ay += TH;
    }
  }
  float step = 2 * UNIT * dt;
  if (d == 1)
    px += step;
  else if (d == 2)
    px -= step;
  else if (d == 3 || d == 4)
    py += step;
  else if (d == 5) {
    int l = at(px - 32.5f, py), r = at(px + 32.5f, py),
        b = at(px - .5f, py + TH);
    if (pass(b))
      d = 3;
    else if (pass(r))
      d = 1;
    else {
      guardian_smash(r, px + 31.5f, py);
      if (pass(l))
        d = 2;
      else
        guardian_smash(l, px - 32.5f, py);
    }
  }
  a->x = px;
  a->y = py;
  a->vx = ax;
  a->vy = ay;
  a->dir = d;
}
/* Spark directions 1=right,2=down,3=left,4=up. The original advances
   until crossing an anchor +/- one tile, snaps to that anchor, then
   evaluates the four neighbors and the corner behind its left side. */
static void spark(Enemy *a, float dt) {
  float px = a->x, py = a->y, ax = a->vx, ay = a->vy;
  int d = a->dir - 1;
  if (d < 0) {
    for (int z = 0; z < 4; z++)
      if (pass(at(px + sxdir[z] * 32.5f, py + sydir[z] * TH))) {
        a->dir = z + 1;
        break;
      }
    a->vx = px;
    a->vy = py;
    return;
  }
  px += sxdir[d] * UNIT * dt;
  py += sydir[d] * UNIT * dt;
  if (px > ax - TW && px < ax + TW && py > ay - TH && py < ay + TH) {
    a->x = px;
    a->y = py;
    return;
  }
  ax += sxdir[d] * TW;
  ay += sydir[d] * TH;
  px = ax;
  py = ay;
  int tx = fl(px / TW), ty = fl(py / TH), wet = 0;
  for (int z = 0; z < 4; z++) {
    int nx = tx + sxdir[z], ny = ty + sydir[z];
    if (get(nx, ny) == 59) {
      smash(nx, ny);
      wet = 1;
    }
  }
  if (wet) {
    particles(tx, ty, 73 + ((int)(a->t * UNIT / 10) % 7));
    a->alive = 0;
    events |= 4;
    return;
  }
  int l = (d + 3) % 4, r = (d + 1) % 4, b = (d + 2) % 4;
  int fw = pass(get(tx + sxdir[d], ty + sydir[d])),
      lw = pass(get(tx + sxdir[l], ty + sydir[l])),
      rw = pass(get(tx + sxdir[r], ty + sydir[r])),
      bw = pass(get(tx + sxdir[b], ty + sydir[b])),
      bl = pass(get(tx + sxdir[b] + sxdir[l], ty + sydir[b] + sydir[l]));
  if (fw && (!lw || bl)) {
  } else if (lw && !bl)
    d = l;
  else if (!fw && rw)
    d = r;
  else if (!fw && !lw && !rw && bw)
    d = b;
  else
    d = -1;
  a->x = px;
  a->y = py;
  a->vx = ax;
  a->vy = ay;
  a->dir = d + 1;
}
static void update_enemies(float dt) {
  for (int i = 0; i < ec; i++) {
    Enemy *a = &e[i];
    if (!a->alive)
      continue;
    int t = a->kind;
    /* Frozen enemies keep their position and animation frame, but touching
       one is still deadly unless invincibility is on. */
    if (!freeze_enemies) {
      a->t += dt;
      if (t == 42 || t == 44) {
        a->x += a->vx * dt;
        float left = a->x - 16.5f;
        if (enemywall(left + (a->vx > 0 ? 44 : 0), a->y))
          a->vx = -a->vx;
      } else if (t == 58)
        guardian(a, dt);
      else if (between(t, 73, 77))
        spark(a, dt);
    }
    if (a->alive && x >= a->x - 16.5f &&
        x <= a->x - 16.5f + (t == 42 || t == 44 ? 44 : 33) && y >= a->y - 15 &&
        y <= a->y + 15)
      die();
  }
}
EXPORT u8 *level_buffer(void) { return levels; }
EXPORT u8 *save_buffer(void) { return solved; }
EXPORT int get_room(void) { return room; }
EXPORT int get_map(int i) { return i >= 0 && i < N ? map[i] : 34; }
EXPORT int portal_offset(int i) {
  if (i < 0 || i >= N || !between(map[i], 46, 50))
    return -1;
  return ((int)(clockt * UNIT) + portal_seed[i]) % 30;
}
EXPORT int get_background(void) { return background; }
EXPORT int get_stars(void) { return countstars(); }
EXPORT int get_fruits(void) { return fruits; }
EXPORT int get_colour(void) { return colour; }
EXPORT int get_bomb(void) { return bomb; }
EXPORT int get_ball_tile(void) {
  if (status)
    return -1;
  if (entering_tube >= 0)
    return 111 + tube_frame();
  return ice ? 41 : 35 + (bomb ? bombcolour : colour);
}
EXPORT int get_death_ready(void) { return status == 1 && delay <= 0; }
EXPORT float get_win_x(void) { return winx; }
EXPORT float get_win_y(void) { return winy; }
EXPORT float get_delay(void) { return delay; }
EXPORT int get_status(void) { return status; }
EXPORT int get_practice(void) { return practice; }
EXPORT float get_x(void) { return x; }
EXPORT float get_y(void) { return y; }
EXPORT int get_events(void) {
  int a = events;
  events = 0;
  return a;
}
EXPORT int get_bounce_pan(void) { return bounce_pan; }
EXPORT int get_bounce_pitch_offset(void) { return (bounce_tile % 50) * 400; }
EXPORT int get_saveflag(void) {
  int a = saveflag;
  saveflag = 0;
  return a;
}
EXPORT int enemy_count(void) { return ec; }
EXPORT int enemy_tile(int i) {
  if (i < 0 || i >= ec || !e[i].alive)
    return -1;
  Enemy *a = &e[i];
  if (a->kind == 42 || a->kind == 44)
    return a->vx >= 0 ? 42 : 44;
  if (a->kind == 58)
    return 65 + ((int)(a->t * UNIT / 3) % 7);
  if (between(a->kind, 73, 77))
    return 73 + ((int)(a->t * UNIT / 10) % 7);
  return a->kind;
}
EXPORT int enemy_width(int i) {
  return i >= 0 && i < ec && (e[i].kind == 42 || e[i].kind == 44) ? 44 : 33;
}
EXPORT int enemy_dir(int i) { return i >= 0 && i < ec ? e[i].dir : 0; }
EXPORT float get_vx(void) { return vx; }
EXPORT void set_analog_steer(float s) { analog_steer = clamp(s, -1.f, 1.f); }
EXPORT float get_vy(void) {
  return startwait ? 0 : vy * (ice ? iceSpeed : UNIT);
}
EXPORT int get_waiting(void) { return startwait; }
EXPORT int get_ice(void) { return ice; }
EXPORT float enemy_x(int i) { return i >= 0 && i < ec ? e[i].x : 0; }
EXPORT float enemy_y(int i) { return i >= 0 && i < ec ? e[i].y : 0; }
EXPORT int particle_tile(int i) {
  return i >= 0 && i < 160 && p[i].t > 0 ? p[i].tile : -1;
}
EXPORT float particle_x(int i) { return p[i].x; }
EXPORT float particle_y(int i) { return p[i].y; }
EXPORT int particle_sx(int i) { return p[i].sx; }
EXPORT int particle_sy(int i) { return p[i].sy; }
EXPORT int particle_w(int i) { return p[i].w; }
EXPORT int particle_h(int i) { return p[i].h; }
static float render_buf[MAX_QUADS * 8];
static int render_bg_n, render_atlas_n;
static float round_i(float v) { return (float)fl(v + .5f); }
static float lerp_f(float a, float b, float t) { return a + (b - a) * t; }
static float pos_f(float v, int snap) { return snap ? round_i(v) : v; }
EXPORT float get_render_x(float alpha) {
  float t = clamp(alpha, 0.f, 1.f);
  return ab(x - prev_x) > 60.f ? x : lerp_f(prev_x, x, t);
}
EXPORT float get_render_y(float alpha) {
  float t = clamp(alpha, 0.f, 1.f);
  return ab(y - prev_y) > 60.f ? y : lerp_f(prev_y, y, t);
}
static void push_quad(int *n, float dx, float dy, float dw, float dh, float sx,
                      float sy, float sw, float sh) {
  int i = *n;
  if (i >= MAX_QUADS)
    return;
  float *q = &render_buf[i * 8];
  q[0] = dx;
  q[1] = dy;
  q[2] = dw;
  q[3] = dh;
  q[4] = sx;
  q[5] = sy;
  q[6] = sw;
  q[7] = sh;
  *n = i + 1;
}
EXPORT float *render_buffer(void) { return render_buf; }
EXPORT int render_bg_count(void) { return render_bg_n; }
EXPORT int render_atlas_count(void) { return render_atlas_n; }
EXPORT int build_render_list(float alpha, int snap) {
  float al = clamp(alpha, 0.f, 1.f);
  int n = 0;
  for (int i = 0; i < N; i++) {
    int t = map[i], tx = i % W, ty = i / W, bn = -1;
    if (between(t, 85, 100))
      bn = t - 85;
    else if (t == 34 || between(t, 46, 50))
      bn = background;
    else if (!(room <= 3 && between(t, 101, 103)))
      bn = background;
    if (bn >= 0) {
      push_quad(&n, (float)(tx * TW), (float)(ty * TH), TW, TH,
                (float)((bn % 4) * 99 + (tx % 3) * TW),
                (float)((bn / 4) * 90 + (ty % 3) * TH), TW, TH);
    }
  }
  render_bg_n = n;
  int start = n;
  for (int i = 0; i < N; i++) {
    int t = map[i];
    if (between(t, 85, 100) || t == 34 || between(t, 46, 50))
      continue;
    float dx = (float)((i % W) * TW), dy = (float)((i / W) * TH);
    if (room <= 3 && between(t, 101, 103)) {
      push_quad(&n, dx, dy, TW, TH, (float)((83 % 14) * TW),
                (float)((83 / 14) * TH), TW, TH);
    }
    if (t >= 0 && t < 196) {
      push_quad(&n, dx, dy, TW, TH, (float)((t % 14) * TW),
                (float)((t / 14) * TH), TW, TH);
    }
  }
  for (int i = 0; i < N; i++) {
    int t = map[i];
    if (between(t, 46, 50)) {
      int off = ((int)(clockt * UNIT) + portal_seed[i]) % 30;
      push_quad(&n, (float)((i % W) * TW), (float)((i / W) * TH), TW, TH,
                (float)((t % 14) * TW), (float)((t / 14) * TH + off), TW, TH);
    }
  }
  for (int i = 0; i < ec; i++) {
    int t = enemy_tile(i);
    if (t >= 0) {
      float w = (float)enemy_width(i);
      float ex = ab(e[i].x - e[i].px) > 60.f ? e[i].x
                                             : lerp_f(e[i].px, e[i].x, al);
      float ey = ab(e[i].y - e[i].py) > 60.f ? e[i].y
                                             : lerp_f(e[i].py, e[i].y, al);
      push_quad(&n, pos_f(ex - 16.5f, snap), pos_f(ey - 15.f, snap), w, TH,
                (float)((t % 14) * TW), (float)((t / 14) * TH), w, TH);
    }
  }
  for (int i = 0; i < 160; i++) {
    if (p[i].t > 0) {
      int t = p[i].tile;
      float qx = lerp_f(p[i].px, p[i].x, al);
      float qy = lerp_f(p[i].py, p[i].y, al);
      push_quad(&n, pos_f(qx, snap), pos_f(qy, snap), (float)p[i].w,
                (float)p[i].h, (float)((t % 14) * TW + p[i].sx),
                (float)((t / 14) * TH + p[i].sy), (float)p[i].w, (float)p[i].h);
    }
  }
  int bt = get_ball_tile();
  if (bt >= 0) {
    float bx = ab(x - prev_x) > 60.f ? x : lerp_f(prev_x, x, al);
    float by = ab(y - prev_y) > 60.f ? y : lerp_f(prev_y, y, al);
    float width = entering_tube >= 0 ? TW : 20.f;
    float height = entering_tube >= 0 ? TH : 20.f;
    push_quad(&n, pos_f(bx - 10.f, snap), pos_f(by - 9.f, snap), width, height,
              (float)((bt % 14) * TW), (float)((bt / 14) * TH), width, height);
  }
  render_atlas_n = n - start;
  return n;
}
/* Debug menu hooks. */
EXPORT void set_position(float nx, float ny) {
  x = prev_x = clamp(nx, 8, W * TW - 8);
  y = prev_y = clamp(ny, 8, H * TH - 8);
  oldswitch = -1;
}
/* Velocity in pixels per second, as get_vx/get_vy report it. Horizontal
   speed is held for one steering lock (like a wall bounce); vertical speed
   lasts until the next bounce or gravity pad resets its magnitude. */
EXPORT void set_velocity(float nvx, float nvy) {
  vx = clamp(nvx, -2000, 2000);
  noSteer = 0;
  if (nvx != 0)
    steerLock = .3f;
  vy = clamp(nvy, -2000, 2000) / (ice ? iceSpeed : UNIT);
}
EXPORT void set_colour(int c) {
  if (c >= 0 && c < 6)
    colour = c;
}
EXPORT void set_ice(int on) {
  ice = !!on;
  if (ice)
    iceSpeed = UNIT;
}
EXPORT void set_bomb(int on) {
  bomb = !!on;
  if (bomb) {
    bombcolour = (randn() >> 16) % 6;
    bombclock = 0;
  }
}
EXPORT int get_noclip(void) { return noclip; }
EXPORT void set_noclip(int on) { noclip = !!on; }
EXPORT int get_freeze_enemies(void) { return freeze_enemies; }
EXPORT void set_freeze_enemies(int on) { freeze_enemies = !!on; }
EXPORT int get_invincible(void) { return invincible; }
EXPORT void set_invincible(int on) { invincible = !!on; }
/* Debug: enter or leave the start prompt. Entering uses the fresh-load
   state 3 (release, press, release), so a held key cannot skip it. */
EXPORT void set_waiting(int on) {
  if (status || entering_tube >= 0)
    return;
  startwait = on ? 3 : 0;
}
/* Debug level shortcuts. Hubs have no death or completion. */
EXPORT int in_level(void) { return !status && room > 4 && entering_tube < 0; }
/* Suicide ignores invincibility. */
EXPORT void suicide(void) {
  if (!in_level())
    return;
  ball_fragments();
  status = 1;
  delay = 80.f / UNIT;
  events |= 8;
}
/* Win as if the last fruit was smashed at the ball's position. */
EXPORT void win_level(void) {
  if (!in_level())
    return;
  fruits = 0;
  complete();
}
/* Star editor: mark room i (0-34) solved and refresh its tube if it is on
   screen in the current hub. */
EXPORT void set_solved(int i, int on) {
  if (i < 0 || i >= 35)
    return;
  solved[i] = on ? 1 : 0;
  int tx = tubex[i] - 1, ty = tubey[i] - 1;
  if (tubeid(tx, ty) == i && between(get(tx, ty), 101, 102))
    put(tx, ty, solved[i] ? 102 : 101);
}
EXPORT void new_game(void) {
  practice = 0;
  custom = 0;
  hub = 1;
  retx = 10;
  rety = 17;
  load(1, -1, -1);
}
EXPORT void restart(void) { load(room, -1, -1); }
/* Level editor: play the 481-byte room the frontend wrote at
   level_buffer() + 39 * 481. Winning raises event 1024 instead of
   advancing; stars are never awarded. */
EXPORT void play_custom(void) {
  custom = 1;
  practice = 1;
  hub = 1;
  retx = 10;
  rety = 17;
  load(CUSTOM_ROOM, -1, -1);
}
EXPORT int get_custom(void) { return custom; }
EXPORT void leave_room(void) {
  practice = 0;
  custom = 0;
  if (room > 4)
    returnhub();
  else
    new_game();
}
EXPORT void select_hub(int h) {
  if (h < 1 || h > 4)
    return;
  practice = 0;
  hub = h;
  custom = 0;
  retx = h == 1 ? 10 : 1;
  rety = h == 3 ? 12 : 17;
  load(h, -1, -1);
}
EXPORT void select_room(int n) {
  if (n < 1 || n > 35)
    return;
  int i = n - 1;
  practice = 0;
  custom = 0;
  hub = room_hub(i);
  retx = tubex[i] - 1;
  rety = tubey[i];
  load(n + 4, -1, -1);
}
EXPORT void practice_room(int n) {
  if (n < 1 || n > 35)
    return;
  int i = n - 1;
  practice = 1;
  custom = 0;
  hub = room_hub(i);
  retx = tubex[i] - 1;
  rety = tubey[i];
  load(n + 4, -1, -1);
}
EXPORT void tick(int keys, float dt) {
  dt = clamp(dt, 0, .0334f);
  prev_x = x;
  prev_y = y;
  for (int i = 0; i < ec; i++) {
    e[i].px = e[i].x;
    e[i].py = e[i].y;
  }
  for (int i = 0; i < 160; i++) {
    if (p[i].t > 0) {
      p[i].px = p[i].x;
      p[i].py = p[i].y;
    }
  }
  /* Do not advance the ball, enemies or simulation while the original
     start prompt is active. Held thrust from the previous room cannot
     dismiss it: the player must release, press, then release again. */
  if (startwait && !status) {
    if (startwait == 3 && !(keys & 4))
      startwait = 2;
    else if (startwait == 2 && (keys & 4))
      startwait = 1;
    else if (startwait == 1 && !(keys & 4))
      startwait = 0;
    return;
  }
  clockt += dt;
  if (invuln > 0)
    invuln--;
  if (bomb && status == 0) {
    bombclock += dt;
    while (bombclock >= .015f) {
      bombclock -= .015f;
      bombcolour = (bombcolour + 1 + (randn() >> 16) % 5) % 6;
    }
  }
  for (int i = 0; i < 160; i++)
    if (p[i].t > 0) {
      float step = dt * UNIT;
      if (p[i].vy < 5.f)
        p[i].vy += p[i].gravity * step;
      p[i].x += p[i].vx * step;
      p[i].y += p[i].vy * step;
      if (p[i].x < -15 || p[i].x > 800 || p[i].y >= 600)
        p[i].t = 0;
    }
  if (status) {
    delay -= dt;
    if (delay <= 0) {
      if (status == 1) {
        delay = 0;
        return;
      } else if (custom) {
        /* A won custom room waits on its final frame; the editor takes over. */
        delay = 0;
        events |= 1024;
        return;
      } else
        returnhub();
    } else
      update_enemies(dt);
    return;
  }
  if (entering_tube >= 0) {
    float centre = (tubex[entering_tube] - 1) * TW + 18.f;
    x += clamp(centre - x, -dt * UNIT, dt * UNIT);
    tube_time += dt;
    if (tube_frame() >= 6)
      enter(entering_tube);
    else
      update_enemies(dt);
    return;
  }
  float dir = (keys & 2 ? 1.f : 0.f) - (keys & 1 ? 1.f : 0.f);
  if (dir == 0.f)
    dir = analog_steer;
  if (!ice) {
    steerLock -= dt;
    if (steerLock <= 0) {
      if (dir == 0) {
        noSteer += dt;
        if (noSteer >= .045f)
          vx = 0;
      } else {
        noSteer = 0;
        float target = dir * 3 * UNIT;
        float step = .5f * UNIT * UNIT * dt;
        if (vx < target)
          vx = vx + step < target ? vx + step : target;
        else if (vx > target)
          vx = vx - step > target ? vx - step : target;
      }
    }
  }
  float speed = ice ? iceSpeed : ((keys & 4) ? 2 * UNIT : UNIT);
  float nx = x + vx * dt, ny = y + vy * speed * dt;
  int left_edge = nx <= 8 && nx < x, right_edge = nx >= W * TW - 8 && nx > x;
  int top_edge = ny <= 8 && ny < y, bottom_edge = ny >= H * TH - 8 && ny > y;
  if (room <= 4 && left_edge && room > 1 && pass(get(0, fl(y / TH)))) {
    load(room - 1, W - 1, room == 3 ? 12 : 17);
    startwait = 0;
    return;
  }
  if (room <= 3 && right_edge && pass(get(W - 1, fl(y / TH)))) {
    load(room + 1, 1, room == 1 ? 17 : room == 2 ? 12 : 17);
    startwait = 0;
    return;
  }
  x = clamp(nx, 8, W * TW - 8);
  y = clamp(ny, 8, H * TH - 8);
  /* Closed map edges act as solid surfaces even where the edge tile is empty. */
  const int edges[BALL_SIDES] = {left_edge, right_edge, bottom_edge, top_edge};
  BallHit hits[BALL_SIDES];
  int gravity_pads = 0, bounced = 0;
  hitice = 0;
  for (int i = 0; i < BALL_SIDES; i++)
    hits[i] = collision(x, y, i >= BOTTOM, ball_dir[i], &gravity_pads);
  /* Noclip: tiles are ignored entirely; only the map edges still bounce. */
  if (noclip) {
    gravity_pads = 0;
    for (int i = 0; i < BALL_SIDES; i++)
      hits[i].tile = 34;
  }
  /* Colour switches are applied before checking any simultaneous skull hit.
     Use the sampled tiles for bounce even if an impact destroys a block. */
  for (int i = 0; i < BALL_SIDES; i++)
    if (between(hits[i].tile, 28, 33))
      touch_switch(hits[i]);
  for (int i = 0; i < BALL_SIDES; i++) {
    if (!noclip)
      contact(hits[i]);
    if (status == 1)
      return;
    int wall = !pass(hits[i].tile);
    if (!wall && !edges[i])
      continue;
    bounced = 1;
    bounce_tile = wall ? hits[i].tile : 0;
    bounce_pan = i < BOTTOM ? ball_dir[i] : 0;
    if (i < BOTTOM) {
      if (steerLock <= 0 || vx * ball_dir[i] > 0)
        events |= 128;
      vx = -ball_dir[i] * UNIT;
      steerLock = .3f;
    } else {
      if (vy * ball_dir[i] > 0)
        events |= 128;
      vy = -ball_dir[i];
    }
  }
  /* Ice takes precedence over other solid surfaces hit in the same tick. */
  if (bounced) {
    ice = hitice;
    if (ice)
      iceSpeed = speed;
  }
  int tx = fl(x / TW), ty = fl(y / TH);
  int centre = noclip ? 34 : get(tx, ty);
  if (between(centre, 81, 82))
    gravity_pads |= centre - 80;
  /* The originals resolve up pads first, then down pads. */
  if (gravity_pads)
    vy = gravity_pads & 2 ? 1 : -1;
  teleport(centre);
  /* The top probe reaches the underside of a tube and starts its animation. */
  if (invuln == 0 && between(hits[TOP].tile, 101, 102)) {
    entering_tube = tubeid(hits[TOP].tx, hits[TOP].ty);
    tube_time = 0;
  }
  if (oldswitch >= 0 && ab((oldswitch % W) * TW + 16 - x) > 36)
    oldswitch = -1;
  else if (oldswitch >= 0 && ab((oldswitch / W) * TH + 15 - y) > 36)
    oldswitch = -1;
  update_enemies(dt);
  complete();
}
