//! Typesets a note as PDF with Typst. The frontend (src/pdfExport) turns the note into Typst source; this
//! compiles it, and says where each image landed so the preview can offer handles on it.
//! The source can only read the images passed with it: no other files, no packages, no network.

use base64::{engine::general_purpose, Engine as _};
use serde::Serialize;
use std::collections::HashMap;
use std::io::Write;
use std::path::Path;
use std::sync::OnceLock;
use typst::diag::{FileError, FileResult, SourceDiagnostic};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::foundations::Label;
use typst::introspection::{Introspector, PagedPosition};
use typst::layout::{Frame, FrameItem, Point, Transform};
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::utils::{LazyHash, PicoStr};
use typst::{Library, LibraryExt, World, WorldExt};
use typst_kit::fonts::{embedded, system, FontStore};
use typst_layout::PagedDocument;

/// Compiles whose cached layout is kept, so changing one image re-does only what it moved.
const CACHE_AGE: usize = 10;

/// The virtual file the template reads how much to shrink each image from.
const FIT_FILE: &str = "fit.json";
/// An image that would need to get smaller than this to stay on its page moves to the next one instead.
const MIN_FIT: f64 = 0.6;
/// Keeps rounding from pushing a fitted image over the edge.
const FIT_SLACK_PT: f64 = 0.5;

/// Offsets are UTF-16 units into the source, the way JavaScript counts.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CompileError {
    message: String,
    /// Where it happened, then the calls that led there.
    offsets: Vec<usize>,
}

/// An image on a page, in points from the page's top left.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlacedImage {
    offset: usize,
    page: usize,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompiledPdf {
    base64: String,
    images: Vec<PlacedImage>,
}

struct NoteWorld {
    library: LazyHash<Library>,
    fonts: &'static FontStore,
    source: Source,
    files: HashMap<String, Bytes>,
}

/// Typst's own LaTeX-style fonts first, then the system's (for Korean and other scripts). Scanned once.
fn fonts() -> &'static FontStore {
    static FONTS: OnceLock<FontStore> = OnceLock::new();
    FONTS.get_or_init(|| {
        let mut store = FontStore::new();
        store.extend(embedded());
        store.extend(system());
        store
    })
}

impl NoteWorld {
    /// `images` maps the names used in `source` to files. An unreadable file is left out, which Typst
    /// then reports at the image that asked for it.
    fn new(source: String, images: &HashMap<String, String>) -> Result<Self, String> {
        let path = VirtualPath::new("main.typ").map_err(|e| e.to_string())?;
        let main = FileId::new(RootedPath::new(VirtualRoot::Project, path));
        let read = |(name, path): (&String, &String)| Some((name.clone(), Bytes::new(std::fs::read(path).ok()?)));
        Ok(Self {
            library: LazyHash::new(Library::default()),
            fonts: fonts(),
            source: Source::new(main, source),
            files: images.iter().filter_map(read).collect(),
        })
    }

    /// Lays out the note, then shrinks each image that only just missed fitting where it belongs. One at a
    /// time, in order: fitting an image moves everything after it. `text_bottom` is None on an endless page.
    fn compile(&mut self, text_bottom: Option<f64>) -> Result<(PagedDocument, Vec<u8>), Vec<CompileError>> {
        let mut fits = HashMap::new();
        let mut document = self.layout(&fits)?;
        let image_count = self.files.len();
        for index in 0..text_bottom.map_or(0, |_| image_count) {
            let name = format!("image-{index}");
            if let Some(fit) = text_bottom.and_then(|bottom| fit_to_page(&document, &name, bottom)) {
                fits.insert(name, fit);
                document = self.layout(&fits)?;
            }
        }
        typst::comemo::evict(CACHE_AGE);
        let pdf = typst_pdf::pdf(&document, &typst_pdf::PdfOptions::default()).map_err(|errors| self.describe_all(&errors))?;
        Ok((document, pdf))
    }

    fn layout(&mut self, fits: &HashMap<String, f64>) -> Result<PagedDocument, Vec<CompileError>> {
        let json = serde_json::to_vec(fits).map_err(plain_error)?;
        self.files.insert(FIT_FILE.to_string(), Bytes::new(json));
        typst::compile::<PagedDocument>(&*self).output.map_err(|errors| self.describe_all(&errors))
    }

    fn describe_all(&self, errors: &[SourceDiagnostic]) -> Vec<CompileError> {
        errors.iter().map(|error| self.describe(error)).collect()
    }

    fn describe(&self, error: &SourceDiagnostic) -> CompileError {
        let own = self.range(error.span);
        let calls = error.trace.iter().filter_map(|call| self.range(call.span));
        CompileError {
            message: error.message.to_string(),
            offsets: own.into_iter().chain(calls).filter_map(|range| self.utf16(range.start)).collect(),
        }
    }

    fn utf16(&self, byte: usize) -> Option<usize> {
        self.source.lines().byte_to_utf16(byte)
    }

    fn find_images(&self, document: &PagedDocument) -> Vec<PlacedImage> {
        let mut found = Vec::new();
        for (page, content) in document.pages().iter().enumerate() {
            self.find_in_frame(&content.frame, Transform::identity(), page, &mut found);
        }
        found
    }

    fn find_in_frame(&self, frame: &Frame, outer: Transform, page: usize, found: &mut Vec<PlacedImage>) {
        for (position, item) in frame.items() {
            let here = outer.pre_concat(Transform::translate(position.x, position.y));
            match item {
                FrameItem::Group(group) => {
                    self.find_in_frame(&group.frame, here.pre_concat(group.transform), page, found);
                }
                FrameItem::Image(_, size, span) => {
                    let Some(offset) = self.range(*span).and_then(|range| self.utf16(range.start)) else { continue };
                    let origin = Point::zero().transform(here);
                    found.push(PlacedImage {
                        offset,
                        page,
                        x: origin.x.to_pt(),
                        y: origin.y.to_pt(),
                        width: size.x.to_pt(),
                        height: size.y.to_pt(),
                    });
                }
                _ => {}
            }
        }
    }
}

/// How much smaller the image must be to stay where the text before it ends, if that is close enough.
/// None too when it is already there, or has no marks because its size was picked by hand.
fn fit_to_page(document: &PagedDocument, name: &str, text_bottom: f64) -> Option<f64> {
    let mark = |suffix: &str| -> Option<PagedPosition> {
        let label = Label::new(PicoStr::intern(&format!("{name}-{suffix}")))?;
        let location = document.introspector().query_label(label).ok()?.location()?;
        document.introspector().elements().position(location).copied()
    };
    let (start, top, bottom, end) = (mark("start")?, mark("top")?, mark("bottom")?, mark("end")?);
    let has_moved = start.page != end.page || (start.point.x - end.point.x).to_pt().abs() > 1.0;
    let height = (bottom.point.y - top.point.y).to_pt();
    let caption = (end.point.y - bottom.point.y).to_pt();
    let fit = (text_bottom - start.point.y.to_pt() - caption - FIT_SLACK_PT) / height;
    (has_moved && (MIN_FIT..1.0).contains(&fit)).then_some(fit)
}

impl World for NoteWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }
    fn book(&self) -> &LazyHash<FontBook> {
        self.fonts.book()
    }
    fn main(&self) -> FileId {
        self.source.id()
    }
    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.source.id() {
            return Ok(self.source.clone());
        }
        Err(FileError::AccessDenied)
    }
    fn file(&self, id: FileId) -> FileResult<Bytes> {
        let name = id.get().vpath().get_without_slash();
        self.files.get(name).cloned().ok_or_else(|| FileError::NotFound(name.into()))
    }
    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.font(index)
    }
    fn today(&self, _offset: Option<Duration>) -> Option<Datetime> {
        None
    }
}

fn plain_error(message: impl ToString) -> Vec<CompileError> {
    vec![CompileError { message: message.to_string(), offsets: Vec::new() }]
}

fn compile_note(source: String, images: &HashMap<String, String>, text_bottom: Option<f64>) -> Result<(CompiledPdf, Vec<u8>), Vec<CompileError>> {
    let mut world = NoteWorld::new(source, images).map_err(plain_error)?;
    let (document, pdf) = world.compile(text_bottom)?;
    let compiled = CompiledPdf { base64: general_purpose::STANDARD.encode(&pdf), images: world.find_images(&document) };
    Ok((compiled, pdf))
}

#[tauri::command]
pub async fn typst_compile(
    source: String,
    images: HashMap<String, String>,
    text_bottom: Option<f64>,
) -> Result<CompiledPdf, Vec<CompileError>> {
    tokio::task::spawn_blocking(move || compile_note(source, &images, text_bottom).map(|(compiled, _)| compiled))
        .await
        .map_err(plain_error)?
}

/// Writes the PDF to `path`. False, with nothing written, when a file is already there and `overwrite` is off.
#[tauri::command]
pub async fn typst_export(
    source: String,
    images: HashMap<String, String>,
    text_bottom: Option<f64>,
    path: String,
    overwrite: bool,
) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        let target = Path::new(&path);
        if !overwrite && target.exists() {
            return Ok(false);
        }
        let (_, pdf) = compile_note(source, &images, text_bottom)
            .map_err(|errors| errors.into_iter().map(|error| error.message).collect::<Vec<_>>().join("; "))?;
        write_whole(target, &pdf, overwrite).map_err(|e| format!("could not write \"{path}\": {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Through a temporary file beside it, so a failed write never leaves half a PDF or harms the old one.
fn write_whole(target: &Path, bytes: &[u8], overwrite: bool) -> std::io::Result<bool> {
    let partial = target.with_file_name(format!(".{}.pdf.partial", uuid::Uuid::new_v4()));
    let write = || {
        let mut file = std::fs::File::create(&partial)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        // It may have appeared while compiling.
        if !overwrite && target.exists() {
            return Ok(false);
        }
        std::fs::rename(&partial, target)?;
        Ok(true)
    };
    let result = write();
    if !matches!(result, Ok(true)) {
        let _ = std::fs::remove_file(&partial);
    }
    result
}

#[cfg(test)]
#[path = "typst_pdf_tests.rs"]
mod tests;
