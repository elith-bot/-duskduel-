from pathlib import Path
import os, sys
root=Path.home()/"DuskFlask"
sys.path.insert(0,str(root))
os.environ["DUSK_HTTPS"]="1"
# Set this to the public web client ID after configuring the production origin.
os.environ.setdefault("GOOGLE_CLIENT_ID","")
from app import app as application
# PythonAnywhere async deployment runs this app through Gunicorn with the
# eventlet worker; Flask-SocketIO is initialized in app.py.
