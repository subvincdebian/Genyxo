# Genyxo code sandbox: Python for data analysis, charts and files.
FROM python:3.12-alpine@sha256:3ed2b2d6f92e4b4fce1ae0ea0e6759f05799626387ec288962e947565ab7d3dc

# DejaVu covers Cyrillic and other scripts in exported PDFs; bubblewrap isolates user code in PID/net/mount/user namespaces.
RUN apk upgrade --no-cache && apk add --no-cache bubblewrap font-dejavu libstdc++ tini \
 && mkdir -p /usr/share/fonts/truetype \
 && ln -s ../dejavu /usr/share/fonts/truetype/dejavu \
 && test -f /usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf

RUN pip install --no-cache-dir --only-binary=:all: \
      pandas==2.2.3 numpy==2.1.3 matplotlib==3.9.2 seaborn==0.13.2 scipy==1.14.1 \
      openpyxl==3.1.5 xlsxwriter==3.2.0 tabulate==0.9.0 python-docx==1.1.2 \
      pypdf==7.4.2 reportlab==4.2.5 python-pptx==1.0.2 \
 && adduser -D -u 10001 runner \
 && MPLCONFIGDIR=/opt/mpl python -c "import matplotlib.pyplot, pandas, scipy, seaborn"  && chmod -R a+rX /opt/mpl

WORKDIR /srv
COPY server.py runner.py /srv/
USER runner
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MPLBACKEND=Agg PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health', timeout=3)"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["python", "/srv/server.py"]
