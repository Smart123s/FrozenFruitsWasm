/* Test-only ball setup. The tests run the production tick. */
#include "../src/game/game.c"

EXPORT void test_ball(float cx, float cy, float dx, int dy, int frozen,
                      int armed) {
  x = prev_x = cx;
  y = prev_y = cy;
  vx = dx;
  vy = dy;
  ice = frozen;
  iceSpeed = 2 * UNIT;
  bomb = armed;
  steerLock = .3f;
  startwait = 0;
}
