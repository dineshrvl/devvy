import hashlib

import devvy

ALGORITHMS = ("md5", "sha1", "sha256", "sha512")


@devvy.tool
def run(inputs, options):
    algorithm = str(options.get("algorithm") or "sha256")
    if algorithm not in ALGORITHMS:
        raise ValueError(f"Unknown algorithm {algorithm!r}; use one of {', '.join(ALGORITHMS)}.")
    return {"digest": hashlib.new(algorithm, str(inputs.get("text", "")).encode("utf-8")).hexdigest()}
