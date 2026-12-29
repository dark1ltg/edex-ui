// Find bar for searching the output of the current terminal
class TerminalSearch {
    constructor() {
        this.bar = document.createElement("div");
        this.bar.id = "terminalSearch";
        this.bar.innerHTML = `<input type="text" placeholder="Search output..." spellcheck="false" aria-label="Search terminal output">
            <span class="terminalSearch-count"></span>
            <button type="button" data-action="prev" title="Previous match (Shift+Enter)">&#9650;</button>
            <button type="button" data-action="next" title="Next match (Enter)">&#9660;</button>
            <button type="button" data-action="close" title="Close (Esc)">&#10005;</button>`;
        document.getElementById("main_shell").append(this.bar);

        this.input = this.bar.querySelector("input");
        this.count = this.bar.querySelector("span");
        this.target = null;

        this.input.addEventListener("input", () => this.find(false, true));
        // Enter from the on-screen keyboard
        this.input.addEventListener("change", e => {
            if (e.detail === "enter") this.find(false);
        });
        this.input.addEventListener("keydown", e => {
            if (e.key === "Enter") {
                e.preventDefault();
                this.find(e.shiftKey);
            } else if (e.key === "Escape") {
                e.preventDefault();
                this.close();
            }
        });
        this.bar.addEventListener("mousedown", e => {
            // Keep focus in the input while clicking buttons
            if (e.target.tagName === "BUTTON") e.preventDefault();
        });
        this.bar.addEventListener("click", e => {
            const action = e.target.dataset.action;
            if (action === "close") this.close();
            else if (action) this.find(action === "prev");
        });

        this.attach();
        const selected = this.target.term.getSelection();
        if (selected && !selected.includes("\n")) {
            this.input.value = selected;
            this.find(false, true);
        }
        this.focus();
    }

    focus() {
        window.keyboard.detach();
        this.input.focus();
        this.input.select();
    }

    attach() {
        this.target = window.term[window.currentTerm];
        this.listener = this.target.getSearch().onDidChangeResults(({resultIndex, resultCount}) => {
            if (!this.input.value) this.count.textContent = "";
            else if (resultCount === 0) this.count.textContent = "No results";
            else this.count.textContent = `${resultIndex < 0 ? "?" : resultIndex + 1}/${resultCount}`;
        });
    }

    clear() {
        if (!this.target) return;
        this.listener.dispose();
        if (Object.values(window.term).includes(this.target)) {
            this.target.search.clearDecorations();
            this.target.term.clearSelection();
        }
        this.target = null;
    }

    // Follows the active tab
    retarget() {
        if (this.target === window.term[window.currentTerm]) return;
        this.clear();
        this.attach();
        this.find(false, true);
    }

    find(backwards, incremental = false) {
        const query = this.input.value;
        if (!query) {
            this.target.search.clearDecorations();
            this.target.term.clearSelection();
            this.count.textContent = "";
            return;
        }
        const options = Object.assign({incremental}, this.target.searchOptions);
        const found = backwards ? this.target.search.findPrevious(query, options) : this.target.search.findNext(query, options);
        if (!found) this.count.textContent = "No results";
    }

    close() {
        this.clear();
        this.bar.remove();
        window.activeTerminalSearch = null;
        window.keyboard.attach();
        window.term[window.currentTerm].term.focus();
    }
}

module.exports = {
    TerminalSearch
};
