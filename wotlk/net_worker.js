var workerID = "";

// Async sims this worker is running, by task id: their progress id (the server's /asyncProgress
// key, once known) and whether the page stopped them.
const asyncTasks = {};

function abortAsync(progressBody) {
	// The server stops the sim and forgets it.
	return fetch("/abortAsync", {
		method: 'POST',
		headers: {
			'Content-Type': 'application/x-protobuf'
		},
		body: progressBody,
	}).catch(() => { });
}

addEventListener('message', async (e) => {
	const msg = e.data.msg;
	const id = e.data.id;

	if (msg == "setID") {
		workerID = id;
		postMessage({ msg: "idconfirm" })
		return;
	}

	// Stop button / batch Cancel: the page has already given up on the task, so it gets no answer.
	if (msg == "abort") {
		const task = asyncTasks[id];
		if (task) {
			task.aborted = true;
			if (task.progressBody) {
				abortAsync(task.progressBody);
			}
		}
		return;
	}

	const isAsync = msg == "raidSimAsync" || msg == "statWeightsAsync" || msg == "bulkSimAsync";
	const task = { aborted: false, progressBody: null };
	if (isAsync) {
		asyncTasks[id] = task;
	}

	var url = "/" + msg;
	let response = await fetch(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/x-protobuf'
		},
		body: e.data.inputData
	});

	var content = await response.arrayBuffer();
	var outputData;
	if (isAsync) {
		task.progressBody = content;
		// Stopped before the server answered.
		if (task.aborted) {
			delete asyncTasks[id];
			abortAsync(content);
			return;
		}
		while (true) {
			let progressResponse = await fetch("/asyncProgress", {
				method: 'POST',
				headers: {
					'Content-Type': 'application/x-protobuf'
				},
				body: content,
			});
			if (task.aborted) {
				delete asyncTasks[id];
				return;
			}

			// If no new data available, stop querying.
			if (progressResponse.status == 204) {
				break
			}

			outputData = await progressResponse.arrayBuffer();
			var uint8View = new Uint8Array(outputData);
			postMessage({
				msg: msg,
				outputData: uint8View,
				id: id + "progress",
			});
			await new Promise(resolve => setTimeout(resolve, 500));
			if (task.aborted) {
				delete asyncTasks[id];
				return;
			}
		}
		delete asyncTasks[id];
	} else {
		outputData = content;
	}

	var uint8View = new Uint8Array(outputData);
	postMessage({
		msg: msg,
		outputData: uint8View,
		id: id,
	});

}, false);

// Let UI know worker is ready.
postMessage({
	msg: "ready"
});
