const download = document.querySelector('#download');
const countLabel = document.querySelector('#count');
const progress = document.querySelector('#progress');
let count = 0;
let busy = false;

function update() {
  download.disabled = busy || !count;
  countLabel.textContent = count === null ? '课件监听已断开，请重新打开窗口' : `已识别 ${count} 份 PPT`;
}

window.courseware.onCount(value => {
  count = value;
  update();
});
window.courseware.onProgress(message => { progress.textContent = message; });

for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', async () => {
    const action = button.dataset.action;
    if (action === 'download') {
      busy = true;
      update();
    }
    try {
      const result = await window.courseware.action(action);
      if (result?.canceled) progress.textContent = '已取消下载';
      else if (result) progress.textContent = `已保存 ${result.saved} 份，失败 ${result.failed} 份`;
    } catch {
      progress.textContent = '操作失败，请重试';
    } finally {
      if (action === 'download') {
        busy = false;
        update();
      }
    }
  });
}
