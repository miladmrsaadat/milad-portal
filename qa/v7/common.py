"""Keep evidence, including private screenshots, outside the portal checkout."""

import os
from pathlib import Path


def output_dir():
    dest = Path(os.environ["PORTAL_QA_OUTPUT"]).resolve()
    if dest.is_relative_to(Path.cwd().resolve()):
        raise ValueError("Set PORTAL_QA_OUTPUT outside the checkout")
    dest.mkdir(parents=True, exist_ok=True, mode=0o700)
    return dest
