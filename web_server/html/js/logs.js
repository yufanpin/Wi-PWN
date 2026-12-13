---
---
/*
  设备日志查看器。

  数据来自固件的环形缓冲区（/logs.json），固件把所有串口输出都同步写进了这块缓冲，
  因此这里看到的就是设备实时的运行日志，不需要再插串口。
*/
var logOutput = getE('logOutput'),
	autoRefreshBox = getE('autoRefresh'),
	logLines = [],
	logTimer = null,
	logFetching = false;

function renderLogs() {
	if (!logOutput) return;
	if (logLines.length == 0) {
		logOutput.innerHTML = escapeHTML("{% t logs.empty %}");
		return;
	}
	logOutput.innerHTML = escapeHTML(logLines.join('\n'));
	/* 始终滚到底部，方便看最新日志 */
	logOutput.scrollTop = logOutput.scrollHeight;
}

function refreshLogs() {
	if (logFetching) return;
	logFetching = true;
	getResponse("logs.json", function(responseText) {
		logFetching = false;
		try {
			var res = JSON.parse(responseText);
			logLines = res.lines || [];
			renderLogs();
		} catch(err) {
			console.error(err);
		}
		fadeIn();
	}, function() {
		logFetching = false;
		fadeIn();
	});
}

function clearLogs() {
	getResponse("logsClear.json", function(responseText) {
		if (responseText == "true") {
			logLines = [];
			renderLogs();
			notify("{% t logs.cleared %}");
		}
	});
}

function toggleAutoRefresh() {
	if (autoRefreshBox && autoRefreshBox.checked) {
		if (logTimer) clearInterval(logTimer);
		logTimer = setInterval(refreshLogs, 2000);
	} else {
		if (logTimer) clearInterval(logTimer);
		logTimer = null;
	}
}

if (autoRefreshBox) {
	autoRefreshBox.addEventListener('change', toggleAutoRefresh);
}

refreshLogs();
toggleAutoRefresh();
