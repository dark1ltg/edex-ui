class DocReader {
    constructor(opts) {
        const modalElementId = "modal_" + opts.modalId;
        const path = opts.path;
        const scale = 1;
        const canvas = document.getElementById(modalElementId).querySelector(".pdf_canvas");
        let loadingTask = null, destroyed = false;
        let pdfDoc = null,
            pageNum = 1,
            pageRendering = false,
            pageNumPending = null,
            zoom = 100

        this.renderPage = (num) => {
            pageRendering = true;
            pdfDoc.getPage(num).then((page) => {
                    const viewport = page.getViewport({ scale: scale });
                    canvas.height = viewport.height;
                    canvas.width = viewport.width;

                    const renderContext = {
                        canvas: canvas,
                        viewport: viewport,
                    };
                    const renderTask = page.render(renderContext);
                    renderTask.promise.then(() => {
                        pageRendering = false;
                        if (pageNumPending !== null) {
                            let next = pageNumPending;
                            pageNumPending = null;
                            this.renderPage(next);
                        }
                    });
            });
            document.getElementById(modalElementId).querySelector(".page_num").textContent = num;
        }

        this.queueRenderPage = (num) => {
            if (pageRendering) {
                pageNumPending = num;
            } else {
                this.renderPage(num);
            }
        }

        this.onPrevPage = () => {
            if (pageNum <= 1) {
                return;
            }
            pageNum--;
            this.queueRenderPage(pageNum);
        }

        this.onNextPage = () => {
            if (!pdfDoc || pageNum >= pdfDoc.numPages) {
                return;
            }
            pageNum++;
            this.queueRenderPage(pageNum);
        }

        this.zoomIn = () => {
            if (zoom >= 200) {
                return;
            }
            zoom = zoom + 10;
            canvas.style.zoom = zoom + "%";
        }

        this.zoomOut = () => {
            if (zoom <= 50) {
                return;
            }
            zoom = zoom - 10;
            canvas.style.zoom = zoom + "%";
        }

        document.getElementById(modalElementId).querySelector(".previous_page").addEventListener('click', this.onPrevPage);
        document.getElementById(modalElementId).querySelector(".next_page").addEventListener('click', this.onNextPage);
        document.getElementById(modalElementId).querySelector(".zoom_in").addEventListener('click', this.zoomIn);
        document.getElementById(modalElementId).querySelector(".zoom_out").addEventListener('click', this.zoomOut);

        // Frees the document and its worker
        this.destroy = () => {
            destroyed = true;
            if (loadingTask) loadingTask.destroy().catch(() => {});
        };

        // pdf.js is an ES module and is only loaded when a PDF is opened
        const pdfjsUrl = file => require("url").pathToFileURL(require("path").join(__dirname, "node_modules/pdfjs-dist", file)).href;
        Promise.all([import(pdfjsUrl("build/pdf.min.mjs")), require("fs").promises.readFile(path)]).then(([pdfjsLib, data]) => {
            if (destroyed) return null;
            pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsUrl("build/pdf.worker.min.mjs");
            loadingTask = pdfjsLib.getDocument({
                data: new Uint8Array(data),
                cMapUrl: pdfjsUrl("cmaps/"),
                standardFontDataUrl: pdfjsUrl("standard_fonts/"),
                wasmUrl: pdfjsUrl("wasm/"),
                iccUrl: pdfjsUrl("iccs/")
            });
            return loadingTask.promise;
        }).then((pdfDoc_) => {
            if (destroyed) return;
            pdfDoc = pdfDoc_;
            document.getElementById(modalElementId).querySelector(".page_count").textContent = pdfDoc.numPages;
            this.renderPage(pageNum);
        }).catch(err => {
            if (destroyed) return;
            console.error(err);
            canvas.replaceWith(document.createTextNode("Failed to load PDF: "+err.message));
        });
    }
}

module.exports = {
    DocReader
};