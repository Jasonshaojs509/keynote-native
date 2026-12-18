on run arguments
    set sourcePath to item 1 of arguments
    set targetPath to item 2 of arguments
    set sourceFile to POSIX file sourcePath
    set targetFile to POSIX file targetPath
    tell application id "com.apple.Keynote"
        set existingIDs to id of documents
        set draftRef to open sourceFile
        if existingIDs contains (id of draftRef) then error "意外匹配已打开的文稿"
        try
            set savedFile to get file of draftRef
            if (POSIX path of savedFile) is not sourcePath then error "临时文稿路径不符"
            set pageCount to count slides of draftRef
            set visibleCount to count (slides of draftRef whose skipped is false)
            with timeout of 1800 seconds
                if targetPath ends with ".m4v" then
                    export draftRef to targetFile as QuickTime movie with properties {movie format:format1080p}
                else
                    export draftRef to targetFile as slide images with properties {image format:PNG, skipped slides:false}
                end if
            end timeout
        on error messageText number errorCode
            close draftRef saving no
            error messageText number errorCode
        end try
        close draftRef saving no
        return "{\"count\":" & pageCount & ",\"visible\":" & visibleCount & "}"
    end tell
end run
