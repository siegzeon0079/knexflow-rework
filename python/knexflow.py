"""Convenience alias for knexflow_library.

Enables both:
    import knexflow
    import knexflow_library
"""

import sys
from knexflow_library import *  # noqa: F401, F403
import knexflow_library as _impl

# Expose all top-level attributes
for _attr in dir(_impl):
    if not _attr.startswith("__"):
        globals()[_attr] = getattr(_impl, _attr)

__version__ = getattr(_impl, "__version__", "0.3.0")

if __name__ == "__main__":
    from knexflow_library.__main__ import main
    main()
