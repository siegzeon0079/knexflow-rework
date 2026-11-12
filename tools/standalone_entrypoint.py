"""PyInstaller standalone executable entrypoint for K'NEX Flow."""
import sys
from knexflow_library.__main__ import main

if __name__ == '__main__':
    # Default standalone executable invocation launches 'app' subcommand if no arguments
    argv = sys.argv[1:] if len(sys.argv) > 1 else ['app']
    sys.exit(main(argv))
