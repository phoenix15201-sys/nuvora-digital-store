FROM mcr.microsoft.com/playwright/python:v1.51.0-noble
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    xvfb xauth x11-utils x11vnc novnc websockify openbox \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY runner.py .
COPY railway_browser_check.py .
ENV PYTHONUNBUFFERED=1
CMD ["python","runner.py"]
