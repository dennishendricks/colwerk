// Table statistics requests in progress by the client's id, so the column profile can abandon them when it closes
export const pendingStats = new Map<string, AbortController>()
