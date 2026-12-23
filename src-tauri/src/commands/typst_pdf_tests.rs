use super::*;

fn compile(source: &str) -> Result<CompiledPdf, Vec<CompileError>> {
    let images = HashMap::from([("image-0".to_string(), concat!(env!("CARGO_MANIFEST_DIR"), "/icons/32x32.png").to_string())]);
    compile_note(source.to_string(), &images, None).map(|(compiled, _)| compiled)
}

#[test]
fn images_are_found_by_their_place_in_the_source() {
    let source = "#set page(width: 200pt, height: 200pt, margin: 10pt)\n한글 #let show-it(img) = img(50pt)\n#show-it(w => image(\"image-0\", width: w))";
    let compiled = compile(source).expect("compiles");
    let [image] = &compiled.images[..] else { panic!("one image, got {:?}", compiled.images) };
    let expected = source[..source.find("image(\"").unwrap()].encode_utf16().count();
    assert_eq!((image.offset, image.page, image.width.round()), (expected, 0, 50.0));
    assert!(image.x >= 10.0 && image.y >= 10.0);
}

#[test]
fn errors_point_at_what_caused_them() {
    let source = "세포 #eval(\"nosuch x\", mode: \"math\")";
    let errors = compile(source).err().expect("fails");
    let call = source[..source.find('"').unwrap()].encode_utf16().count();
    assert!(errors[0].offsets.contains(&call), "{errors:?}");
}

#[test]
fn files_outside_the_note_cannot_be_read() {
    assert!(compile("#read(\"/etc/hosts\")").is_err());
    assert!(compile("#image(\"../../secret.png\")").is_err());
}

#[test]
fn an_existing_file_is_replaced_only_when_asked() {
    let path = std::env::temp_dir().join(format!("mycelium-pdf-{}.pdf", uuid::Uuid::new_v4()));
    assert!(write_whole(&path, b"one", false).unwrap());
    assert!(!write_whole(&path, b"two", false).unwrap());
    assert_eq!(std::fs::read(&path).unwrap(), b"one");
    assert!(write_whole(&path, b"two", true).unwrap());
    assert_eq!(std::fs::read(&path).unwrap(), b"two");
    std::fs::remove_file(&path).unwrap();
}

/// Text down to `filled` points from the top of a 200pt page, then a 100pt-tall image marked as the template marks it.
fn figure_after(filled: u32) -> CompiledPdf {
    let source = format!(
        r#"#set page(width: 200pt, height: 200pt, margin: 0pt)
#let mark(name) = block(height: 0pt, above: 0pt, below: 0pt, [#metadata(none)#label(name)])
#let size = 100pt * json("fit.json").at("image-0", default: 1)
#block(height: {filled}pt, below: 0pt)
#mark("image-0-start")
#block(breakable: false, above: 0pt, {{
  mark("image-0-top")
  block(above: 0pt, below: 0pt, image("image-0", width: size))
  mark("image-0-bottom")
  mark("image-0-end")
}})"#
    );
    let images = HashMap::from([("image-0".to_string(), concat!(env!("CARGO_MANIFEST_DIR"), "/icons/32x32.png").to_string())]);
    compile_note(source, &images, Some(200.0)).expect("compiles").0
}

#[test]
fn an_image_shrinks_to_stay_on_its_page_only_when_it_nearly_fits() {
    let place = |filled| {
        let image = &figure_after(filled).images[0];
        (image.page, image.height.round())
    };
    assert_eq!(place(50), (0, 100.0), "fits as it is");
    assert_eq!(place(120), (0, 80.0), "nearly fits: shrunk");
    assert_eq!(place(160), (1, 100.0), "far from fitting: next page, full size");
}
