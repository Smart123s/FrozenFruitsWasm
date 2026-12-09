/* Test-only entry seam. Compiled separately; not linked into the game. */
#include "../src/game/game.c"
EXPORT void test_hub(int n) {
  load(n < 12 ? 1 : n < 22 ? 2 : 3, -1, -1);
  practice = 0;
}
EXPORT int test_tube(int n) {
  int tx = tubex[n] - 1, ty = tubey[n] - 1;
  return contact((BallHit){tx, ty, get(tx, ty)});
}
