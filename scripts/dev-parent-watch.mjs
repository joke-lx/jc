// scripts/dev-parent-watch.mjs — 子进程看门狗：父进程没了就自杀。
//
// 为什么需要：Windows 上父进程被强杀（任务管理器 / TaskStop / SIGKILL）时不会连带
// 杀掉子进程 —— 残留的 vite 会占住 5182、残留的 serve 会占住 7878 并锁着 .tool/jc.db，
// 下一次 `pnpm start` 直接报「端口被占用」。
//
// 父进程正常退出时会主动 SIGTERM 子进程，这层只是兜底「父进程没走正常流程就死了」。
import process from 'node:process'

/** 进程是否还活着。EPERM = 存在但无权限，仍算活着。 */
export function isAlive(pid) {
  if (!pid || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e && e.code === 'EPERM'
  }
}

/**
 * 轮询父进程存活；父进程消失时调用 onDead。
 * @param {number} parentPid 父进程 pid（无效值 = 不看门狗）
 * @param {() => void} onDead 父进程消失后的回调（一般负责杀掉自己的子进程并退出）
 * @param {number} intervalMs 轮询间隔
 */
export function startParentWatch(parentPid, onDead, intervalMs = 1000) {
  const pid = Number(parentPid)
  if (!isAlive(pid)) return null
  const timer = setInterval(() => {
    if (isAlive(pid)) return
    clearInterval(timer)
    try {
      onDead()
    } catch {
      /* 回调出错也不能让看门狗停摆 */
    }
  }, intervalMs)
  // unref：看门狗本身不该拖住事件循环（子进程/server 才是存活理由）
  if (typeof timer.unref === 'function') timer.unref()
  return timer
}
