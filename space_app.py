import os
import sys
from pathlib import Path

# Add backend directory to sys.path so 'app' package resolves cleanly
BASE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE_DIR / "backend"))

import gradio as gr
from app.main import app as fastapi_app

# Minimal Gradio interface
with gr.Blocks(title="Expense Tracker") as demo:
    gr.Markdown(
        """# 💰 Expense Tracker
The interactive web application is running on root **`/`**.
- [Open Full Web Application](/)
- [Interactive API Documentation](/docs)
- [Health Check](/health)
"""
    )

# Mount Gradio at /gradio so root / serves the full React App
app = gr.mount_gradio_app(fastapi_app, demo, path="/gradio")

if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 7860))
    uvicorn.run("space_app:app", host="0.0.0.0", port=port, reload=False)
