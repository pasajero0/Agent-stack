// @deprecated delete: the reuse of git answers was reverted (4 percent gain, risk of a stale read)
import { it } from "vitest";

// vitest fails a test file with no test, so this one stays until the file is deleted.
it("holds nothing: this file waits for deletion", () => {});
