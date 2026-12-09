/* Test-only entry seam. Compiled separately; not linked into the game. */
#include "../src/game/game.c"
EXPORT void test_hub(int n) {
  load(n < 12 ? 1 : n < 22 ? 2 : 3, -1, -1);
  practice = 0;
}
EXPORT void test_tube(int n) {
  x = (tubex[n] - 1) * TW + 16.f;
  y = tubey[n] * TH + 6.f;
  vx = 0;
  vy = -1;
  startwait = 0;
}
