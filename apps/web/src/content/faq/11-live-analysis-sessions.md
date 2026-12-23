# Does the server keep my demo during analysis?

No. The raw `.dem` is never uploaded or stored on the server.

When you analyze locally, the parsed demo stays in this browser. Closing the tab ends that local session.

A live analysis session, when a backend is configured, uploads only the already-parsed demo. The server keeps that parsed payload in RAM while the room is active and drops it when the host ends the session or the idle timeout expires. Participants receive playback, drawings, pings, and chat over the room connection. The raw `.dem` is still never uploaded.

Saving selected rounds stores a gzip-compressed slice of the chosen rounds: match header and metadata plus only those rounds. It does not store the whole match and it does not store the raw `.dem`.
