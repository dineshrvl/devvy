"""The tool itself: plain Python, no web code, so it is easy to test on its own."""
import hashlib

ALGORITHMS = ("md5", "sha1", "sha256", "sha512")


class BadInput(ValueError):
    """A problem with the input: the reply is {"error": ...} with status 400."""


def run(inputs: dict, options: dict) -> dict:
    algorithm = str(options.get("algorithm") or "sha256")
    if algorithm not in ALGORITHMS:
        raise BadInput(f"Unknown algorithm {algorithm!r}; use one of {', '.join(ALGORITHMS)}.")
    text = inputs.get("text")
    if not isinstance(text, str):
        raise BadInput("The input 'text' is required.")
    return {"outputs": {"digest": hashlib.new(algorithm, text.encode("utf-8")).hexdigest()}}
